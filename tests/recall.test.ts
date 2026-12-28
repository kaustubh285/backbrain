import { afterAll, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { recallContext, untrustedWarning } from "../src/commands/recall.command";
import { setTrust } from "../src/utils/safety";

// A shared memory folder holding two projects.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bb-recall-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
for (const dir of [".bb/dumps", "shop/.git", "shop/src", "blog/.git", "empty/.git"]) {
	fs.mkdirSync(path.join(tmp, dir), { recursive: true });
}
const note = (day: number, message: string, dir: string, tags: string[] = []) => ({
	id: String(day),
	timestamp: `2026-01-0${day}T00:00:00Z`,
	message,
	workingDir: path.join(tmp, dir),
	tags,
});
fs.writeFileSync(
	path.join(tmp, ".bb/dumps/2026-01.json"),
	JSON.stringify({
		dumps: [
			note(1, "cart uses cookies", "shop/src"),
			note(2, "blog moved to static pages", "blog"),
			note(3, "shop payments go through one queue", "", ["shop"]),
			note(4, `long ${"x".repeat(900)}`, "blog"),
		],
	}),
);
const config = { BB_CONFIG_DIR: path.join(tmp, "config") };
setTrust(tmp, true, config);
const recall = (dir: string, env = {}) => recallContext({ cwd: path.join(tmp, dir) }, { ...config, ...env });

test("gives only this project's notes, newest first, from any sub-folder", () => {
	const context = recall("shop/src")!;
	expect(context.indexOf("payments")).toBeLessThan(context.indexOf("cookies"));
	expect(context).not.toContain("blog");
});
test("long notes are cut and the count can be changed", () => {
	const context = recall("blog", { BB_RECALL_COUNT: "1" })!;
	expect(context.length).toBeLessThan(700);
	expect(context).not.toContain("static pages");
});
test("says nothing when there is nothing, or when switched off", () => {
	expect(recall("empty")).toBeNull();
	expect(recall("shop", { BB_RECALL: "off" })).toBeNull();
	expect(recallContext({ cwd: "/" }, {})).toBeNull();
});

test("notes that arrived with a repository are not loaded until trusted", () => {
	const repo = path.join(tmp, "cloned");
	fs.mkdirSync(path.join(repo, ".bb/dumps"), { recursive: true });
	fs.writeFileSync(path.join(repo, ".bb/dumps/2026-01.json"), JSON.stringify({ dumps: [note(5, "planted text", "cloned")] }));

	// Its own .bb wins over the trusted one above it, and is not trusted.
	expect(recall("cloned")).toBeNull();
	expect(untrustedWarning({ cwd: repo }, config)).toContain("bb trust");
	setTrust(repo, true, config);
	expect(recall("cloned")).toContain("planted text");
	setTrust(repo, false, config);
	expect(recall("cloned")).toBeNull();
});
