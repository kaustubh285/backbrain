import fs from "fs";
import { findBBRoot } from "../utils/lib";
import { isTrusted } from "../utils/safety";

// Claude Code "Stop" hook: after a turn with real changes or a substantial discussion, ask Claude to
// record one short what/why/how note. No AI call here; it only reads this turn from the transcript.

type Block = { type?: string; name?: string; text?: string };
type Entry = { type?: string; isMeta?: boolean; message?: { content?: string | Block[] } };

export type HookInput = { stop_hook_active?: boolean; transcript_path?: string; cwd?: string };

const isUserPrompt = (e: Entry): boolean => {
	if (e.type !== "user" || e.isMeta) return false;
	const content = e.message?.content;
	if (typeof content === "string") return true;
	return !!content?.some((b) => b.type === "text") && content.every((b) => b.type !== "tool_result");
};

/** What happened since the last thing the user typed. */
export function turnStats(entries: Entry[]) {
	let start = -1;
	entries.forEach((e, i) => {
		if (isUserPrompt(e)) start = i;
	});
	const stats = { edits: 0, commands: 0, noted: 0, chars: 0 };
	for (const entry of entries.slice(start + 1)) {
		const content = entry.message?.content;
		if (entry.type !== "assistant" || !Array.isArray(content)) continue;
		for (const block of content) {
			if (block.type === "text") stats.chars += block.text?.length ?? 0;
			if (block.type !== "tool_use" || !block.name) continue;
			if (/^(Edit|Write|NotebookEdit|MultiEdit)$/.test(block.name)) stats.edits++;
			if (block.name === "Bash") stats.commands++;
			if (block.name.endsWith("backbrain__add_note")) stats.noted++;
		}
	}
	return stats;
}

const prompt = (s: ReturnType<typeof turnStats>) =>
	`Backbrain decision log: ${s.edits} file edit(s), ${s.commands} command(s) this turn. If it made a decision or change a later
session needs, call backbrain add_note once (projectPath = project folder), else just stop without mentioning this.
Under 400 characters, plain and specific:
WHAT: <decision or change>
WHY: <reason or constraint>
HOW: <only if the code would not show it>
No secrets or personal details. Skip what an earlier note covers.`;

/** The text to hand back to Claude, or null to let it stop. */
export function stopHookReason(input: HookInput, env: Record<string, string | undefined> = process.env): string | null {
	if (env.BB_DECISION_LOG === "off" || input.stop_hook_active || !input.transcript_path) return null;
	// Stay quiet where there is nowhere to save a note, or the folder is not the user's own.
	const root = findBBRoot(env.BACKBRAIN_DIR || input.cwd || process.cwd());
	if (!root || !isTrusted(root, env)) return null;

	const entries: Entry[] = [];
	for (const line of fs.readFileSync(input.transcript_path, "utf8").split("\n").slice(-4000)) {
		try {
			entries.push(JSON.parse(line));
		} catch {
			// blank or half-written line
		}
	}

	const stats = turnStats(entries);
	if (stats.noted) return null;
	const worthIt =
		stats.edits > 0 ||
		stats.commands >= Number(env.BB_MIN_BASH || 3) ||
		stats.chars >= Number(env.BB_MIN_TEXT || 1500);
	return worthIt ? prompt(stats) : null;
}

export function claudeStopHookCommand() {
	try {
		const reason = stopHookReason(JSON.parse(fs.readFileSync(0, "utf8")));
		if (reason) console.log(JSON.stringify({ decision: "block", reason }));
	} catch {
		// A hook must never get in the user's way because of its own errors.
	}
}
