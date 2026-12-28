import { spawnSync } from "child_process";
import fs from "fs";
import inquirer from "inquirer";
import os from "os";
import path from "path";
import type { BrainDump } from "../types";
import { BB_DUMP_PATH } from "../utils/constants";
import { findBBRoot } from "../utils/lib";
import { isPlainFile, isTrusted, printable, protectMemory, setTrust } from "../utils/safety";
import { createMemory } from "./init.command";

const PERMISSION = "mcp__backbrain__add_note";
// Also matches the shell script this replaces, so nobody ends up with two hooks.
const OURS = /hook claude-(stop|session-start)|backbrain-decision-log/;

type HookGroup = { matcher?: string; hooks?: { type: string; command: string; timeout?: number }[] };
export type ClaudeSettings = {
	permissions?: { allow?: string[]; [key: string]: unknown };
	hooks?: { Stop?: HookGroup[]; SessionStart?: HookGroup[]; [key: string]: unknown };
	[key: string]: unknown;
};

const EVENTS = [
	// Not on "resume": that session still has its context.
	{ event: "SessionStart", name: "claude-session-start", matcher: "startup|clear|compact" },
	{ event: "Stop", name: "claude-stop", matcher: undefined },
] as const;

/** Returns new settings with the Backbrain hooks added (cli) or removed (null). Keeps everything else. */
export function withBackbrain(settings: ClaudeSettings, cli: string | null): ClaudeSettings {
	const next: ClaudeSettings = structuredClone(settings);
	next.hooks = { ...next.hooks };

	for (const { event, name, matcher } of EVENTS) {
		const groups = (next.hooks[event] ?? [])
			.map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((h) => !OURS.test(h.command ?? "")) }))
			.filter((group) => group.hooks.length);
		if (cli) {
			const hooks = [{ type: "command", command: `${cli} hook ${name}`, timeout: 15 }];
			groups.push(matcher ? { matcher, hooks } : { hooks });
		}
		if (groups.length) next.hooks[event] = groups;
		else delete next.hooks[event];
	}
	if (!Object.keys(next.hooks).length) delete next.hooks;

	const allow = (next.permissions?.allow ?? []).filter((p) => p !== PERMISSION);
	if (cli) allow.push(PERMISSION);
	if (allow.length || next.permissions?.allow) next.permissions = { ...next.permissions, allow };
	return next;
}

const quote = (s: string) => `"${s}"`;

/** `bb` if it is on PATH, otherwise this very script, so the hook works from a local build too. */
function cliCommand(): string[] {
	const found = spawnSync("bb", ["--version"], { stdio: "ignore" });
	return found.status === 0 ? ["bb"] : [process.execPath, path.resolve(process.argv[1]!)];
}

/** Add or remove the hooks and MCP server. Returns false if Claude Code isn't on this computer. */
function connectClaude(remove: boolean): boolean {
	const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
	const file = path.join(dir, "settings.json");
	const claude = (args: string[]) => spawnSync("claude", args, { stdio: "ignore" });
	if (!fs.existsSync(dir) && claude(["--version"]).status !== 0) return false;

	let settings: ClaudeSettings = {};
	if (fs.existsSync(file)) {
		try {
			settings = JSON.parse(fs.readFileSync(file, "utf8"));
		} catch {
			console.error(`${file} is not valid JSON. Fix it, then run 'bb setup' again.`);
			process.exit(1);
		}
		fs.copyFileSync(file, `${file}.bak`);
	}

	const cli = cliCommand();
	const shellCli = (cli.length > 1 ? cli.map(quote) : cli).join(" ");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify(withBackbrain(settings, remove ? null : shellCli), null, 2)}\n`);
	if (remove) return true;

	const add = ["mcp", "add", "--scope", "user", "backbrain", "--", ...cli, "mcp-server"];
	if (claude(["mcp", "get", "backbrain"]).status !== 0 && claude(add).status !== 0) {
		console.log(`Could not register the MCP server. Run:\n  claude ${add.join(" ")}`);
	}
	return true;
}

/** Notes that were here before setup are only recalled once the user says they are theirs. */
async function confirmNotes(root: string) {
	if (isTrusted(root)) return;
	const dumps = path.join(root, BB_DUMP_PATH);
	const notes: BrainDump[] = fs
		.readdirSync(dumps)
		.map((f) => path.join(dumps, f))
		.filter((f) => f.endsWith(".json") && isPlainFile(f))
		.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")).dumps)
		.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

	let yes = notes.length === 0; // nothing to vouch for
	if (!yes) {
		console.log(`Found ${notes.length} existing note(s) in ${printable(root)}. The newest:`);
		for (const n of notes.slice(0, 3)) console.log(`  - ${printable(n.message).split("\n")[0]!.slice(0, 90)}`);
		// Never assume yes when there is nobody to ask.
		if (process.stdin.isTTY) {
			({ yes } = await inquirer.prompt([
				{ type: "confirm", name: "yes", message: "Are these yours? Claude will read them.", default: false },
			]));
		}
	}
	if (yes) setTrust(root, true);
	else console.log("These notes will not be recalled. Run 'bb setup' in a terminal to change that.");
}

export async function setupCommand(tool: string | undefined, options: { remove?: boolean }) {
	if (tool && tool !== "claude") {
		console.error(`Unknown tool '${printable(tool)}'. Only Claude Code is set up automatically: bb setup`);
		process.exit(1);
	}
	if (options.remove) {
		connectClaude(true);
		console.log("Recall and the decision log are off. Your notes are untouched.");
		console.log("To also remove the MCP server: claude mcp remove backbrain -s user");
		return;
	}

	let root = findBBRoot(process.cwd());
	if (!root) {
		await createMemory();
		root = process.cwd();
	}
	protectMemory(root);
	await confirmNotes(root);
	console.log(`Notes are kept in ${printable(path.join(root, ".bb"))}`);

	if (connectClaude(false)) console.log("Claude Code: recall and the decision log are on. Restart it, then work as usual.");
	else console.log("Claude Code was not found. For other AI tools, run: bb mcp-config");
}
