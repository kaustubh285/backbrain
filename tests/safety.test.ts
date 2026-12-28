import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";

// The real CLI, in throwaway folders, with its own trust list.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bb-safety-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = path.resolve(import.meta.dir, "../src/index.ts");
const env = { ...process.env, BB_CONFIG_DIR: path.join(tmp, "config"), BACKBRAIN_DIR: "" };
const run = (cwd: string, cmd: string[]) =>
	Bun.spawnSync(cmd, { cwd, env, stdin: "ignore" }).stdout.toString();
const bb = (cwd: string, ...args: string[]) => run(cwd, [process.execPath, cli, ...args]);

const repo = path.join(tmp, "repo");
const app = path.join(repo, "app");
const marker = path.join(tmp, "ran");

beforeAll(() => {
	fs.mkdirSync(app, { recursive: true });
	run(repo, ["git", "init", "-q"]);
	bb(app, "init", "-y");
	bb(app, "note", "clean \u001b]0;title\u0007 text");
});

test("notes stay out of git, even when init runs below the repository root", () => {
	expect(run(repo, ["git", "status", "--porcelain", "-uall"])).not.toContain(".bb");
});

test("only the owner can read the notes", () => {
	const dumps = path.join(app, ".bb/dumps");
	const file = path.join(dumps, fs.readdirSync(dumps)[0]!);
	for (const p of [path.join(app, ".bb"), dumps, file]) expect(fs.statSync(p).mode & 0o077).toBe(0);
});

test("control characters in a note are not printed", () => {
	const output = bb(app, "s", "clean");
	expect(output).toContain("clean ]0;title text");
	expect(output).not.toContain("\u001b]0;");
});

test("saving a note runs nothing named in the folder's git settings", () => {
	const script = `touch ${marker}`;
	run(repo, ["git", "config", "core.fsmonitor", `${script}; false`]);
	run(repo, ["git", "config", "filter.x.clean", `${script}; cat`]);
	fs.writeFileSync(path.join(repo, ".gitattributes"), "*.txt filter=x\n");
	fs.writeFileSync(path.join(repo, "a.txt"), "one\n");
	// Staged without the filter, then touched, so a content check would be needed.
	run(repo, ["git", "-c", "core.fsmonitor=false", "-c", "filter.x.clean=cat", "add", "a.txt"]);
	fs.utimesSync(path.join(repo, "a.txt"), new Date(0), new Date(0));
	fs.rmSync(marker, { force: true });

	expect(bb(app, "note", "hello")).toContain("Note saved");
	expect(fs.existsSync(marker)).toBe(false);
});

test("a symlinked note file is neither read nor written through", () => {
	const project = path.join(tmp, "linked");
	fs.mkdirSync(project);
	bb(project, "init", "-y");
	const outside = path.join(tmp, "outside.json");
	fs.writeFileSync(outside, JSON.stringify({ dumps: [], secret: "outside" }));
	const month = new Date().toISOString().slice(0, 7);
	fs.symlinkSync(outside, path.join(project, `.bb/dumps/${month}.json`));

	bb(project, "note", "hello");
	expect(fs.readFileSync(outside, "utf8")).not.toContain("hello");
	expect(fs.lstatSync(path.join(project, `.bb/dumps/${month}.json`)).isSymbolicLink()).toBe(true);
});

test("a search starting with dashes is text, not an option", () => {
	expect(bb(app, "s", "--ai", "--", "--help")).not.toContain("Usage:");
});
