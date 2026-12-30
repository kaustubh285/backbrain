import fs from "fs";
import path from "path";
import { printable } from "../utils/safety";
import type { BrainDump } from "../types";
import {
	displaySearchResults,
	BB_DUMP_PATH,
	getAllBrainDumpFilePaths,
	getConfigFile,
	getBBPath,
	getMonthString,
	searchResultFormat,
} from "../utils";
import { searchV2Helper } from "@/utils/search/helper";
import { rankByRelevance } from "@/utils/search/rank";

export async function searchBrainDumpCommand(
	query: string[],
	returnResults: boolean = false,
	searchResultLimit?: number,
	specificListOfFiles: string[] | null = null,
	aiMode: boolean = false
) {
	if (!returnResults && !aiMode) console.log("Searching all notes...");
	const bbPath = await getBBPath();
	const config = await getConfigFile(bbPath);
	const combinedQuery = query.join(" ").trim();

	const searchResults: Array<{
		item: BrainDump; scores?: {
			fuzzyMatch: Number;
			recency: Number;
			gitContext: Number;
			tagMatch: Number;
			final: Number;
		}
	}> = [];
	const allFilePaths = specificListOfFiles ? specificListOfFiles : await getAllBrainDumpFilePaths(bbPath);

	// All files are read before ranking: how rare a word is depends on every note.
	const dumps: BrainDump[] = allFilePaths.flatMap(
		(filePath) => (JSON.parse(fs.readFileSync(filePath, "utf8")) as { dumps: BrainDump[] }).dumps,
	);
	const candidates = combinedQuery
		? rankByRelevance(dumps, combinedQuery, config.search.searchFields)
		: dumps
			.filter((dump) => dump?.message?.trim())
			.map((item) => ({ item, relevance: 0 }));
	searchResults.push(...await searchV2Helper(config, candidates));

	const resultLimit = searchResultLimit ? searchResultLimit : config?.search?.resultLimit || (combinedQuery ? 10 : 5);

	const uniqueResults = new Map();
	for (const result of searchResults) {
		const id = result.item.id;
		if (!uniqueResults.has(id) ||
			Number(result.scores?.final || 0) > Number(uniqueResults.get(id).scores?.final || 0)) {
			uniqueResults.set(id, result);
		}
	}
	const deduplicatedResults = Array.from(uniqueResults.values());


	if (combinedQuery) {
		deduplicatedResults.sort((a, b) => Number(b.scores?.final || 0) - Number(a.scores?.final || 0));
	} else {
		deduplicatedResults.sort((a, b) => {
			const timeA = new Date(a.item.timestamp).getTime();
			const timeB = new Date(b.item.timestamp).getTime();
			return timeB - timeA;
		});
	}

	const limitedResults = deduplicatedResults.slice(0, resultLimit);

	if (returnResults) {
		return limitedResults;
	}
	if (!aiMode && deduplicatedResults.length > limitedResults.length) {
		console.log(
			`\n(Showing ${limitedResults.length} of ${deduplicatedResults.length} results)`,
		);
	}

	if (aiMode) {

		// One line per note: this is read by a model, so every extra field costs tokens.
		for (const { item } of limitedResults) {
			const tags = item.tags?.filter((t) => t !== "ai").join(",") || "";
			const folder = item.workingDir ? ` ${path.basename(item.workingDir)}` : "";
			const message = item.message.replace(/\s*\n\s*/g, " ");
			console.log(printable(`- ${item.timestamp.slice(0, 10)}${folder} [${tags}]: ${message}`));
		}
	} else {
		displaySearchResults(limitedResults, combinedQuery || undefined);
	}

}
