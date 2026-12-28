import type { BrainDump, BBConfig } from "../../types";
import { getCurrentBranch, getGitUncommittedChanges, getWorkingDir } from "../privacy";

export const searchV2Helper = async (config: BBConfig, searchResults: {
	item: BrainDump;
	relevance: number;
}[]) => {
	// Need to check if user's config allows branch name, working dir, uncommitted changes
	// SEVERELY Affects score!!
	// TODO: check if config should have bypass for search!
	const currentBranch = getCurrentBranch(config);
	const currentWorkingDir = await getWorkingDir(config);
	const currentHasUncommitted = getGitUncommittedChanges(config);

	return searchResults.map(({ item, relevance }) => {
		const now = new Date();
		const itemDate = new Date(item.timestamp);
		const daysSince = (now.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24);
		const recencyScore = Math.exp(-daysSince / 7);

		let gitContextScore = 0;


		if (item.branch && currentBranch && item.branch === currentBranch) {
			gitContextScore += 1.0;
		}

		if (item.workingDir && currentWorkingDir && item.workingDir === currentWorkingDir) {
			gitContextScore += 0.5;
		}

		if (item.hasUncommittedChanges) {
			gitContextScore += 0.3;
		}

		// What the note is about decides the order; recency and git context settle close calls.
		const finalScore =
			0.8 * relevance + 0.1 * recencyScore + 0.1 * Math.min(gitContextScore / 1.8, 1);

		return {
			item,
			scores: {
				fuzzyMatch: relevance,
				recency: recencyScore,
				gitContext: gitContextScore,
				tagMatch: 0,
				final: finalScore
			},
			finalScore
		};
	});

};
