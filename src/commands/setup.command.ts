import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { findBBRoot } from "../utils/lib";

const PERMISSION = "mcp__backbrain__add_note";
// Also matches the shell script this replaces, so nobody ends up with two hooks.
const OURS = /hook claude-stop|backbrain-decision-log/;

type HookGroup = { matcher?: string; hooks?: { type: string; command: string; timeout?: number }[] };
export type ClaudeSettings = {
	permissions?: { allow?: string[]; [key: string]: unknown };
	hooks?: { Stop?: HookGroup[]; [key: string]: unknown };
	[key: string]: unknown;
};

/** Returns new settings with the Backbrain hook added (command) or removed (null). Keeps everything else. */
export function withBackbrain(settings: ClaudeSettings, command: string | null): ClaudeSettings {
	const next: ClaudeSettings = structuredClone(settings);
	const stop = (next.hooks?.Stop ?? [])
		.map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((h) => !OURS.test(h.command ?? "")) }))
		.filter((group) => group.hooks.length);
	if (command) stop.push({ hooks: [{ type: "command", command, timeout: 15 }] });

	next.hooks = { ...next.hooks, Stop: stop };
	if (!stop.length) delete next.hooks.Stop;
	if (!Object.keys(next.hooks).length) delete next.hooks;

	const allow = (next.permissions?.allow ?? []).filter((p) => p !== PERMISSION);
	if (command) allow.push(PERMISSION);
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
	const hook = [...(cli.length > 1 ? cli.map(quote) : cli), "hook", "claude-stop"].join(" ");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify(withBackbrain(settings, options.remove ? null : hook), null, 2)}\n`);
	console.log(`${options.remove ? "Removed decision logging from" : "Added decision logging to"} ${file}`);

	const claude = (args: string[]) => spawnSync("claude", args, { stdio: "ignore" });
	if (options.remove) {
		console.log("The MCP server is left in place. To remove it: claude mcp remove backbrain -s user");
		return;
	}
	const add = ["mcp", "add", "--scope", "user", "backbrain", "--", ...cli, "mcp-server"];
	if (claude(["mcp", "get", "backbrain"]).status === 0) console.log("MCP server 'backbrain' is already registered.");
	else if (claude(add).status === 0) console.log("Registered the 'backbrain' MCP server.");
	else console.log(`Could not register the MCP server. Run:\n  claude ${add.join(" ")}`);

	if (!findBBRoot(process.cwd())) {
		console.log("No .bb directory here yet. Run 'bb init' in your project (or a folder above your projects).");
	}
	console.log("Restart Claude Code to pick up the changes.");
}
