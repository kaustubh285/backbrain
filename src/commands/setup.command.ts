import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { findBBRoot } from "../utils/lib";
import { isTrusted, printable } from "../utils/safety";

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

export function setupClaudeCommand(options: { remove?: boolean }) {
	const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
	const file = path.join(dir, "settings.json");

	let settings: ClaudeSettings = {};
	if (fs.existsSync(file)) {
		try {
			settings = JSON.parse(fs.readFileSync(file, "utf8"));
		} catch {
			console.error(`${file} is not valid JSON. Fix it first; nothing was changed.`);
			process.exit(1);
		}
		fs.copyFileSync(file, `${file}.bak`);
	}

	const cli = cliCommand();
	const shellCli = (cli.length > 1 ? cli.map(quote) : cli).join(" ");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify(withBackbrain(settings, options.remove ? null : shellCli), null, 2)}\n`);
	console.log(`${options.remove ? "Removed Backbrain hooks from" : "Added Backbrain hooks (recall and decision log) to"} ${file}`);

	const claude = (args: string[]) => spawnSync("claude", args, { stdio: "ignore" });
	if (options.remove) {
		console.log("The MCP server is left in place. To remove it: claude mcp remove backbrain -s user");
		return;
	}
	const add = ["mcp", "add", "--scope", "user", "backbrain", "--", ...cli, "mcp-server"];
	if (claude(["mcp", "get", "backbrain"]).status === 0) console.log("MCP server 'backbrain' is already registered.");
	else if (claude(add).status === 0) console.log("Registered the 'backbrain' MCP server.");
	else console.log(`Could not register the MCP server. Run:\n  claude ${add.join(" ")}`);

	const root = findBBRoot(process.cwd());
	if (root && !isTrusted(root)) {
		console.log(`Notes in ${printable(root)} are not trusted yet. If they are yours, run 'bb trust'.`);
	}
	if (!root) {
		console.log("No .bb directory here yet. Run 'bb init' in your project (or a folder above your projects).");
	}
	console.log("Restart Claude Code to pick up the changes.");
}
