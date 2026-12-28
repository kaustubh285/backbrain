import { afterAll, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { updateJsonFile } from "../src/utils/store";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bb-store-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const file = path.join(tmp, "notes.json");
const read = () => JSON.parse(fs.readFileSync(file, "utf8")).list;

test("processes saving at the same time all get their entry in", async () => {
	const store = path.resolve(import.meta.dir, "../src/utils/store.ts");
	const script = `import { updateJsonFile } from ${JSON.stringify(store)};
		updateJsonFile(${JSON.stringify(file)}, { list: [] }, (d) => d.list.push(process.pid));`;
	const runs = Array.from({ length: 20 }, () => Bun.spawn([process.execPath, "-e", script]).exited);
	expect(await Promise.all(runs)).toEqual(Array(20).fill(0));
	expect(read()).toHaveLength(20);
	expect(fs.readdirSync(tmp)).toEqual(["notes.json"]);
}, 30_000);

test("a lock left by a dead process is cleared", () => {
	fs.writeFileSync(`${file}.lock`, "");
	const old = new Date(Date.now() - 60_000);
	fs.utimesSync(`${file}.lock`, old, old);
	updateJsonFile(file, { list: [] as number[] }, (d) => d.list.push(1));
	expect(read().at(-1)).toBe(1);
});
