import { afterAll, describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { stopHookReason } from "../src/commands/hook.command";
import { withBackbrain } from "../src/commands/setup.command";
import { setTrust } from "../src/utils/safety";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bb-test-"));
fs.mkdirSync(path.join(tmp, ".bb"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const user = { type: "user", message: { content: "do it" } };
const uses = (...names: string[]) => ({
	type: "assistant",
	message: { content: names.map((name) => ({ type: "tool_use", name })) },
});
const run = (entries: object[], extra = {}, env = {}) => {
	const transcript = path.join(tmp, "t.jsonl");
	fs.writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join("\n"));
	const config = { BB_CONFIG_DIR: path.join(tmp, "config") };
	setTrust(tmp, true, config);
	return stopHookReason({ transcript_path: transcript, cwd: tmp, ...extra }, { ...config, ...env });
};

describe("stop hook", () => {
	test("asks for a note after an edit or several commands", () => {
		expect(run([user, uses("Edit")])).toContain("1 file edit(s)");
		expect(run([user, uses("Bash", "Bash", "Bash")])).toContain("3 command(s)");
	});
	test("stays quiet for small turns, or once a note exists", () => {
		expect(run([user, uses("Bash")])).toBeNull();
		expect(run([user, uses("Edit", "mcp__backbrain__add_note")])).toBeNull();
		expect(run([user, uses("Edit"), user])).toBeNull();
	});
	test("never loops, can be switched off, and needs a .bb directory", () => {
		expect(run([user, uses("Edit")], { stop_hook_active: true })).toBeNull();
		expect(run([user, uses("Edit")], {}, { BB_DECISION_LOG: "off" })).toBeNull();
		expect(run([user, uses("Edit")], { cwd: "/" })).toBeNull();
	});
});

describe("settings", () => {
	const mine = { hooks: [{ type: "command", command: "say done" }] };
	const before = {
		theme: "dark",
		hooks: { Stop: [mine, { hooks: [{ type: "command", command: "~/x/backbrain-decision-log.sh" }] }] },
	};

	test("adds each hook once, replacing the old script, and keeps the rest", () => {
		const twice = withBackbrain(withBackbrain(before, "bb"), "bb");
		expect(twice.theme).toBe("dark");
		expect(twice.hooks?.Stop?.map((g) => g.hooks?.[0]?.command)).toEqual(["say done", "bb hook claude-stop"]);
		expect(twice.hooks?.SessionStart?.map((g) => g.hooks?.[0]?.command)).toEqual(["bb hook claude-session-start"]);
		expect(twice.permissions?.allow).toEqual(["mcp__backbrain__add_note"]);
	});
	test("remove leaves only what was not ours", () => {
		const after = withBackbrain(withBackbrain({}, "bb"), null);
		expect(after.hooks).toBeUndefined();
		expect(withBackbrain(before, null).hooks?.Stop).toEqual([mine]);
	});
});
