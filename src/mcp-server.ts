#!/usr/bin/env node
// ASSISTED BY AI: This file sets up an MCP server that integrates with the Backbrain CLI tool.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import packageJson from "../package.json";
import { findBBRoot } from "./utils/lib";
import { printable } from "./utils/safety";

const server = new McpServer({
	name: packageJson.name,
	version: packageJson.version,
});


// ---------------------------------------------------------------------------------------------
// Which project's .bb/ to use. AI clients start this server in all kinds of directories (the
// IDE's install dir, $HOME, /), so the server's cwd alone is not reliable. In order:
//   1. `projectPath` passed to the tool call (any directory inside the project)
//   2. BACKBRAIN_DIR environment variable (set it in the client's MCP config)
//   3. the project remembered by find_bb_directory earlier in this session
//   4. the server's working directory
// Each candidate is searched upward, like `bb` does, so a sub-directory works too.
// ---------------------------------------------------------------------------------------------
let rememberedProject: string | null = null;

// dir = project root (has .bb/); cwd = where the search started, used as the CLI's working directory
// so notes record the folder the AI was actually working in.
type Resolved = { dir: string; cwd: string; source: string } | { dir: null; tried: string[] };

const resolveProject = (projectPath?: string): Resolved => {
	const candidates: [string, string | undefined][] = [
		["projectPath argument", projectPath],
		["BACKBRAIN_DIR", process.env.BACKBRAIN_DIR],
		["find_bb_directory", rememberedProject ?? undefined],
		["server working directory", process.cwd()],
	];
	const tried: string[] = [];
	for (const [source, start] of candidates) {
		if (!start) continue;
		const dir = findBBRoot(start);
		if (dir) {
			const abs = path.resolve(start);
			const usable = fs.existsSync(abs) && fs.statSync(abs).isDirectory() && abs.startsWith(dir);
			return { dir, cwd: usable ? abs : dir, source };
		}
		tried.push(`${source}: ${start}`);
		// An explicit path that has no .bb is an error, not something to silently replace.
		if (source === "projectPath argument") break;
	}
	return { dir: null, tried };
};

const notFound = (r: { tried: string[] }) => ({
	content: [{
		type: "text" as const,
		text: `❌ No .bb directory found (searched upward from each):\n${r.tried.map((t) => `  • ${t}`).join("\n")}\n` +
			"💡 Pass projectPath (the user's project directory), call find_bb_directory with startPath, " +
			"or run 'bb setup' in the project.",
	}],
});

const projectPathSchema = z.string().optional()
	.describe("Absolute path of the user's project (or any folder inside it). Pass it whenever you know the project directory.");

// Run the Backbrain CLI that shipped with this server (same version), with the same runtime.
// Falls back to `bb` on PATH (e.g. when running from source).
const bundledCli = (() => {
	try {
		const p = fileURLToPath(new URL("./index.js", import.meta.url));
		return fs.existsSync(p) ? p : null;
	} catch {
		return null;
	}
})();
const runBB = (args: string[], cwd: string, timeout?: number) =>
	bundledCli
		? safeExecArgs(process.execPath, [bundledCli, ...args], cwd, { timeout })
		: safeExecArgs(process.env.BACKBRAIN_CLI || "bb", args, cwd, { timeout });

const safeExecArgs = (command: string, args: string[] = [], workingDir?: string, options: { suppressErrors?: boolean; timeout?: number } = {}) => {
	try {
		const result = spawnSync(command, args, {
			cwd: workingDir || process.cwd(),
			encoding: "utf8",
			stdio: options.suppressErrors ? "pipe" : ["pipe", "pipe", "pipe"],
			timeout: options.timeout || 10000 // 10 second default timeout
		});

		if (result.error) {
			if (result.error.code === 'ETIMEDOUT') {
				throw new Error(`Command timed out after ${(options.timeout || 10000) / 1000} seconds`);
			}
			throw result.error;
		}

		if (result.status !== 0 && !options.suppressErrors) {
			throw new Error(`Command failed with status ${result.status}: ${result.stderr}`);
		}

		return result.stdout ? result.stdout.toString().trim() : '';
	} catch (error) {
		if (options.suppressErrors) {
			return `Error: ${error instanceof Error ? error.message : 'Command failed'}`;
		}
		throw error;
	}
};

const sanitizeInput = (input: string): string => {
	return input.replace(/[;&|`$(){}[\]\\<>]/g, '').trim();
};

const validateInputLength = (input: string, maxLength: number = 1000): boolean => {
	return input.length <= maxLength;
};



server.registerTool(
	"find_bb_directory",
	{
		title: "Find BackBrain Directory",
		description: "Locate the nearest .bb directory by traversing up the directory tree. Use this first to ensure Backbrain is available.",
		inputSchema: z.object({
			startPath: z.string().optional().describe("Directory to search from, upward (use the user's project directory). Defaults to BACKBRAIN_DIR or the server's working directory.")
		})
	},
	async ({ startPath }) => {
		const start = startPath || process.env.BACKBRAIN_DIR || process.cwd();
		if (startPath && !fs.existsSync(startPath)) {
			return { content: [{ type: "text", text: `❌ Cannot access directory: ${startPath}` }] };
		}
		const dir = findBBRoot(start);
		if (!dir) {
			return {
				content: [{
					type: "text",
					text: `❌ No .bb directory found in ${start} or any parent directory.\n💡 User needs to run 'bb setup' in their project directory.`,
				}],
			};
		}
		rememberedProject = dir;
		return {
			content: [{
				type: "text",
				text: `✅ Found bb directory: ${path.join(dir, ".bb")}\n📁 Project ${dir} will be used for the rest of this session (unless a tool gets projectPath).`,
			}],
		};
	}
);


server.registerTool(
	"search_notes",
	{
		title: "Search Notes with Intelligent Ranking",
		description: `Search user's notes with AI-powered ranking (relevance + recency + git context).

			WHEN TO USE:
			• User asks about past work: "What was I working on with auth?"
			• User needs context: "What bugs did I find in the payment system?"
			• User seems stuck: "I'm having trouble with React hooks" → search "react hooks"
			• Before suggesting new notes: Always search first to provide context

			SEARCH STRATEGY:
			• Use specific keywords from user's conversation
			• Try broader terms if specific search returns nothing
			• Empty query returns recent notes (good for "what was I doing lately")

			OUTPUT: Returns ranked results with git context, timestamps, and relevance scores.`,

		inputSchema: z.object({
			query: z.string().optional().describe("Search keywords extracted from user conversation (leave empty for recent activity)"),
			projectPath: projectPathSchema,
		})
	},
	async ({ query = "", projectPath }) => {
		const project = resolveProject(projectPath);
		if (!project.dir) return notFound(project);
		const bbDir = project.dir;

		try {
			if (query && !validateInputLength(query)) {
				return {
					content: [{ type: "text", text: "❌ Query too long. Please use a shorter search term." }]
				};
			}

			const sanitizedQuery = query ? sanitizeInput(query) : "";

			const args = sanitizedQuery ? ["s", "--ai", "--", sanitizedQuery] : ["s", "--ai"];
			const output = runBB(args, project.cwd);

			return {
				content: [{
					type: "text",
					text: output || "No notes found matching your criteria."
				}]
			};
		} catch (error) {
			return {
				content: [{
					type: "text",
					text: `❌ Search failed: ${error instanceof Error ? error.message : 'Unknown error'}`
				}]
			};
		}
	}
);


server.registerTool(
	"add_note",
	{
		title: "Capture Note with Smart Tagging",
		description: `Capture a note with appropriate tags based on content type.

		Every note added here is also tagged "ai", so the user can tell them apart.

		AVAILABLE TAGS & WHEN TO USE:
		• ideas: Creative thoughts, feature suggestions, "what if we...", brainstorming
		• notes: Meeting notes, reminders, general information, documentation
		• tasks: TODOs, action items, "need to do", work assignments
		• bugs: Issues, errors, problems, "this is broken", debugging notes
		• links: URLs, references, resources, documentation links
		• important: Things the user must not lose sight of
		• customTag: Your own tag like "meeting", "review", "research"

		SMART TAGGING EXAMPLES:
		• "I need to refactor the auth module" → tasks
		• "Found a bug in payment processing" → bugs
		• "Idea: add dark mode toggle" → ideas
		• "Meeting notes from standup" → notes
		• "Check this documentation: https://..." → links

		Multi-line messages are fine: put the line breaks in the message.`,

		inputSchema: z.object({
			message: z.string().describe("The note content to capture"),
			tag: z.enum(["ideas", "notes", "tasks", "bugs", "links", "important"]).optional().describe("Predefined tag"),
			customTag: z.string().optional().describe("Custom tag name (letters, numbers, - and _), in addition to or instead of tag"),
			projectPath: projectPathSchema,
		})
	},
	async ({ message, tag, customTag, projectPath }) => {
		const project = resolveProject(projectPath);
		if (!project.dir) return notFound(project);
		const bbDir = project.dir;

		try {
			if (!validateInputLength(message, 10000)) {
				return {
					content: [{ type: "text", text: "❌ Message too long. Please use a shorter message." }]
				};
			}

			if (customTag && !validateInputLength(customTag, 50)) {
				return {
					content: [{ type: "text", text: "❌ Custom tag too long. Please use a shorter tag name." }]
				};
			}

			const sanitizedMessage = message;
			let sanitizedCustomTag = "";

			if (customTag) {
				sanitizedCustomTag = customTag.replace(/[^a-zA-Z0-9\-_]/g, '');
				if (sanitizedCustomTag !== customTag) {
					return {
						content: [{ type: "text", text: "❌ Custom tag contains invalid characters. Use only letters, numbers, hyphens, and underscores." }]
					};
				}
			}

			// Long flags (the CLI's short ones differ: -i is "important", -d is "ideas").
			const args = ["note", "--ai"];
			if (tag) args.push(`--${tag}`);
			if (sanitizedCustomTag) args.push("--tag", sanitizedCustomTag);
			// "--" ends the options, so a message starting with "-" is kept as text.
			args.push("--", sanitizedMessage);

			const output = runBB(args, project.cwd, 15000);
			const tagLabel = `[${["ai", tag, sanitizedCustomTag].filter(Boolean).join(", ")}]`;

			return {
				content: [{
					type: "text",
					text: `📝 Note captured ${tagLabel} in ${bbDir}\n${output || `"${message.slice(0, 80)}${message.length > 80 ? '...' : ''}"`}`
				}]
			};
		} catch (error) {
			return {
				content: [{
					type: "text",
					text: `❌ Failed to capture note: ${error instanceof Error ? error.message : 'Unknown error'}`
				}]
			};
		}
	}
);

server.registerTool(
	"list_recent",
	{
		title: "List Recent Notes",
		description: "Get the most recent notes. Perfect for 'what was I doing' questions or getting recent context.",
		inputSchema: z.object({
			limit: z.number().optional().describe("Number of recent notes to show (default: according to config)"),
			projectPath: projectPathSchema,
		})
	},
	async ({ limit, projectPath }) => {
		const project = resolveProject(projectPath);
		if (!project.dir) return notFound(project);
		const bbDir = project.dir;

		try {
			const output = runBB(["s", "--ai"], project.cwd);

			// The CLI prints a JSON block after "## AI_OUTPUT"; trim its results to `limit`.
			if (limit && output.includes("## AI_OUTPUT")) {
				try {
					const begin = output.indexOf("{", output.indexOf("## AI_OUTPUT"));
					const stop = output.indexOf("## AI_OUTPUT_END");
					const data = JSON.parse(output.slice(begin, stop === -1 ? undefined : stop));
					if (Array.isArray(data.results)) data.results = data.results.slice(0, limit);
					return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
				} catch {
					// fall through to the untrimmed output
				}
			}

			return {
				content: [{ type: "text", text: output || "No recent notes found." }]
			};
		} catch (error) {
			return {
				content: [{
					type: "text",
					text: ` Failed to list recent notes: ${error instanceof Error ? error.message : 'Unknown error'}`
				}]
			};
		}
	}
);

server.registerTool(
	"get_status",
	{
		title: "Get Backbrain Status",
		description: "Check Backbrain status, current git context, and project information.",
		inputSchema: z.object({ projectPath: projectPathSchema })
	},
	async ({ projectPath }) => {
		const project = resolveProject(projectPath);
		if (!project.dir) return notFound(project);
		const bbDir = project.dir;

		try {
			let status = "Backbrain Status\n\n";
			status += ` Project Directory: ${bbDir} (from ${project.source})\n`;

			try {
				const branch = safeExecArgs("git", ["-c", "core.fsmonitor=false", "branch", "--show-current"], bbDir, { suppressErrors: true });

				status += `Git Branch: ${branch || "Not in git repo"}\n`;
			} catch {
				status += "Git Branch: Not in git repo\n";
			}

			try {
				const config = JSON.parse(fs.readFileSync(path.join(bbDir, ".bb", "config.json"), "utf8"));
				status += `\nPrivacy: ${JSON.stringify(config.privacy)}\nTags: ${(config.tags || []).join(", ")}\n`;
			} catch {
				status += "\nConfiguration: Unable to load\n";
			}

			return {
				content: [{ type: "text", text: printable(status) }]
			};
		} catch (error) {
			return {
				content: [{
					type: "text",
					text: ` Failed to get status: ${error instanceof Error ? error.message : 'Unknown error'}`
				}]
			};
		}
	}
);

const transport = new StdioServerTransport();
await server.connect(transport);
