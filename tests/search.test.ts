import { describe, expect, test } from "bun:test";
import { queryTerms, rankByRelevance } from "../src/utils/search/rank";

const note = (id: string, message: string) => ({ id, message, timestamp: "2026-01-01T00:00:00Z" });
const notes = [
	note("a1", "WHAT: retired Redis. WHY: the cache cost more than it saved. HOW: removed the service"),
	note("b2", "WHAT: apps are exposed through a tunnel. WHY: no open ports for public traffic"),
	note("c3", "WHAT: alerts go to the phone via webhooks. HOW: set up in notify.sh"),
	note("d4", "WHAT: added a login page. WHY: the setup needs accounts"),
];
const search = (query: string) =>
	rankByRelevance(notes, query, ["message"])
		.sort((a, b) => b.relevance - a.relevance)
		.map((r) => r.item.id);

describe("natural-language search", () => {
	test("a question finds the note about its subject", () => {
		expect(search("why did we retire redis?")[0]).toBe("a1");
		expect(search("how are apps exposed publicly")[0]).toBe("b2");
		expect(search("webhook alerts setup")[0]).toBe("c3");
	});
	test("word endings and single typos still match", () => {
		expect(search("retiring")).toEqual(["a1"]);
		expect(search("tunel")).toEqual(["b2"]);
		expect(search("webhokos")).toEqual(["c3"]);
	});
	test("partial words match while typing", () => {
		expect(search("webh")).toEqual(["c3"]);
	});
	test("unrelated queries return nothing", () => {
		expect(search("kubernetes")).toEqual([]);
		expect(search("kubernetes cluster setup")).toEqual([]);
		expect(search("")).toEqual([]);
	});
	test("filler words are ignored unless there is nothing else", () => {
		expect(queryTerms("why did we do the thing")).toEqual(["thing"]);
		expect(queryTerms("how to")).toEqual(["how", "to"]);
	});
});
