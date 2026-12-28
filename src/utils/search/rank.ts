import type { BBConfig, BrainDump } from "../../types";

// Word-by-word relevance, so that a question ("why did we drop X?") finds the note about X.

const STOPWORDS = new Set(
	("a about an and any are as at be been but by can did do does for from had has have how i if in into is it " +
		"its me my of on or our should so that the their them then there these they this those to us was we " +
		"were what when where which who why will with would you your").split(" "),
);

// Notes below this relevance are left out: they only share a minor word with the query.
const MIN_RELEVANCE = 0.25;

/** Crude English stemming, applied to both sides: retired/retiring/retire -> "retir". */
function stem(word: string): string {
	let out = word;
	for (const suffix of ["ingly", "edly", "ing", "ed", "ly", "es", "s"]) {
		if (out.endsWith(suffix) && !out.endsWith("ss") && out.length - suffix.length >= 3) {
			out = out.slice(0, -suffix.length);
			break;
		}
	}
	if (out.length > 4 && out.endsWith("e")) out = out.slice(0, -1);
	return out;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function queryTerms(query: string): string[] {
	const all = words(query);
	const meaningful = all.filter((w) => !STOPWORDS.has(w));
	// A query made only of stopwords ("how to") is still a query.
	return [...new Set((meaningful.length ? meaningful : all).map(stem))];
}

/** True if one insert, delete, replace or swap of neighbours turns a into b. */
function oneEditApart(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	while (i < a.length && a[i] === b[i]) i++;
	if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
	if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
	const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
	return swapped || a.slice(i + 1) === b.slice(i + 1);
}

/** How well a term matches the best word: exact 1, prefix 0.8, typo 0.6, none 0. */
function matchTerm(term: string, haystack: string[]): number {
	let best = 0;
	for (const word of haystack) {
		if (word === term) return 1;
		if (term.length >= 3 && word.startsWith(term)) best = Math.max(best, 0.8);
		else if (best < 0.6 && term.length >= 5 && oneEditApart(term, word)) best = 0.6;
	}
	return best;
}

function fieldText(item: BrainDump, fields: BBConfig["search"]["searchFields"]): string {
	return fields
		.map((field) => {
			const value = item[field];
			return Array.isArray(value) ? value.join(" ") : (value ?? "");
		})
		.join(" ");
}

/**
 * Relevance (0..1) of every matching note. Rare words count for more than common ones, and a word in
 * the opening of a note (its subject) counts for a little more than one buried further down.
 */
export function rankByRelevance(
	items: BrainDump[],
	query: string,
	fields: BBConfig["search"]["searchFields"],
): { item: BrainDump; relevance: number }[] {
	const terms = queryTerms(query);
	if (!terms.length) return [];

	const docs = items.map((item) => {
		const all = words(fieldText(item, fields)).map(stem);
		const head = words((item.message ?? "").slice(0, 120)).map(stem);
		return { item, hits: terms.map((t) => matchTerm(t, all)), headHits: terms.map((t) => matchTerm(t, head)) };
	});

	const weights = terms.map((_, i) => {
		const found = docs.filter((d) => d.hits[i]).length;
		return Math.log(1 + (docs.length - found + 0.5) / (found + 0.5));
	});
	const total = weights.reduce((a, b) => a + b, 0);
	const weighted = (hits: number[]) => hits.reduce((sum, hit, i) => sum + hit * weights[i]!, 0) / total;

	return docs
		.map((d) => ({ item: d.item, relevance: 0.85 * weighted(d.hits) + 0.15 * weighted(d.headHits) }))
		.filter((d) => d.relevance >= MIN_RELEVANCE);
}
