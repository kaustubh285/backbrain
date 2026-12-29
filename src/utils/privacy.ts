import { execSync } from "child_process";
import type { BrainDumpOptions, BBConfig } from "../types";

const SAFE_GIT = "-c core.fsmonitor=false -c core.hooksPath=/dev/null --no-optional-locks";

export function getGitUncommittedChanges(config: BBConfig): boolean {
	if (config.privacy.hideUncommittedChanges) {
		return false;
	}
	try {
		// Not "git status": it can run programs named in the folder's git config or attributes.
		const git = (args: string) =>
			execSync(`git ${SAFE_GIT} ${args}`, {
				stdio: ["ignore", "pipe", "ignore"],
				encoding: "utf8",
				cwd: process.cwd(),
				timeout: 1000,
			}).trim();
		if (git("ls-files --others --exclude-standard --directory --no-empty-directory")) return true;
		try {
			return git("diff-index --name-only --ignore-submodules HEAD --") !== "";
		} catch {
			return git("ls-files --cached") !== ""; // no commit yet
		}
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
		const branch = execSync(`git ${SAFE_GIT} branch --show-current`, {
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
