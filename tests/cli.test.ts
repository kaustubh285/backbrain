import { afterAll, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { isTrusted } from "../src/utils/safety";

// `bb setup` as a new user meets it: throwaway folders and settings, and no real `claude` on PATH.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bb-cli-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const env = {
	...process.env,
	PATH: "/usr/bin:/bin",
	BACKBRAIN_DIR: "",
	BB_CONFIG_DIR: path.join(tmp, "config"),
	CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
};
fs.mkdirSync(env.CLAUDE_CONFIG_DIR);
const cli = path.resolve(import.meta.dir, "../src/index.ts");
const bb = (cwd: string, ...args: string[]) => {
	const run = Bun.spawnSync([process.execPath, cli, ...args], { cwd, env, stdin: "ignore" });
	return run.stdout.toString() + run.stderr.toString();
};
const folder = (name: string) => {
	const dir = path.join(tmp, name);
	fs.mkdirSync(dir, { recursive: true });
	return dir;
};
const settings = () => fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR, "settings.json"), "utf8");

test("one command creates the folder, trusts it and connects Claude Code", () => {
	const project = folder("new");
	expect(bb(project, "setup")).toContain("recall and the decision log are on");
	expect(fs.existsSync(path.join(project, ".bb/config.json"))).toBe(true);
	expect(isTrusted(project, env)).toBe(true);
	expect(settings()).toContain("hook claude-session-start");
	expect(settings()).toContain("hook claude-stop");
});

test("notes that were already there are not trusted without a yes", () => {
	const project = folder("cloned");
	fs.mkdirSync(path.join(project, ".bb/dumps"), { recursive: true });
	fs.writeFileSync(
		path.join(project, ".bb/dumps/2026-01.json"),
		JSON.stringify({ dumps: [{ id: "1", timestamp: "2026-01-01T00:00:00Z", message: "someone else's note" }] }),
	);
	const output = bb(project, "setup"); // no terminal, so nobody to ask
	expect(output).toContain("someone else's note");
	expect(output).toContain("will not be recalled");
	expect(isTrusted(project, env)).toBe(false);
});

test("--remove turns the hooks off and keeps the notes", () => {
	const project = folder("new");
	bb(project, "setup", "claude", "--remove");
	expect(settings()).not.toContain("hook claude");
	expect(fs.existsSync(path.join(project, ".bb"))).toBe(true);
});

test("help shows only what a new user needs", () => {
	const help = bb(tmp, "--help");
	for (const name of ["setup", "note", "search|s"]) expect(help).toContain(name);
	for (const name of ["trust", "mcp-server", "hook", "config", "reset", "dump", "init"]) {
		expect(help).not.toMatch(new RegExp(`^  ${name}\\b`, "m"));
	}
	expect(bb(tmp, "help", "--all")).toContain("reset");
});
