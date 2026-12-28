import { execSync } from "child_process";
import type { BrainDumpOptions, BBConfig } from "../types";

export function getGitUncommittedChanges(config: BBConfig): boolean {
	if (config.privacy.hideUncommittedChanges) {
		return false;
	}
	try {
		const status = execSync("git status --porcelain", {
			stdio: ["ignore", "pipe", "ignore"], // no git errors outside a repo
			encoding: "utf8",
			cwd: process.cwd(),
			timeout: 1000,
		}).trim();
		return status.length > 0;
	} catch (error) {
		return false;
	}
}

export async function getWorkingDir(config: BBConfig): Promise<string> {
	return config.privacy.hideWorkingDir ? "" : process.cwd();
}

export function getCurrentBranch(config: BBConfig): string | null {
	if (config.privacy.hideBranchName) {
		return "";
	}
	try {
		// Unlike rev-parse, this also works before the first commit.
		const branch = execSync("git branch --show-current", {
			stdio: ["ignore", "pipe", "ignore"],
			encoding: "utf8",
			cwd: process.cwd(),
			timeout: 1000,
		}).trim();
		return branch;
	} catch (error) {
		return "";
	}
}

export function getTags(options: BrainDumpOptions, config: BBConfig) {
	const tags: string[] = [];
	if (options.tag) {
		tags.push(options.tag);
	}
	const optionTags = Object.keys(options).filter(
		(key) => options[key as keyof BrainDumpOptions] === true,
	);

	if (!config.tags) {
		console.log(
			"You do not have any tags configured. You can add tags to your config to use this feature. or run `bb config --add-tags notes ideas tasks` to add default tags. or update the config file",
		);
	} else {
		for (const tag of optionTags) {
			// "imporatant" was the default spelling in configs created before 1.2.1
			if (config.tags.includes(tag) || (tag === "important" && config.tags.includes("imporatant"))) {
				tags.push(tag);
			}
		}
	}

	return tags;
}
