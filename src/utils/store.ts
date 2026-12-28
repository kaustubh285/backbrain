import fs from "fs";

// Several sessions can save notes at once, so changing a JSON file takes a lock, and the new
// contents replace the old file in one step (a reader never sees half a file).

const STALE_MS = 10_000; // a lock this old was left behind by a process that died
const WAIT_MS = 15_000;

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function lock(lockPath: string) {
	const deadline = Date.now() + WAIT_MS;
	while (true) {
		try {
			fs.closeSync(fs.openSync(lockPath, "wx"));
			return;
		} catch (error: any) {
			if (error.code !== "EEXIST") throw error;
		}
		try {
			if (Date.now() - fs.statSync(lockPath).mtimeMs > STALE_MS) fs.rmSync(lockPath, { force: true });
		} catch {
			// the holder released it just now
		}
		if (Date.now() > deadline) throw new Error(`Timed out waiting for ${lockPath}`);
		sleep(10 + Math.random() * 20);
	}
}

/** Read, change and save a JSON file without losing changes made by other processes. */
export function updateJsonFile<T>(filePath: string, initial: T, change: (data: T) => void): void {
	const lockPath = `${filePath}.lock`;
	const tempPath = `${filePath}.${process.pid}.tmp`;
	lock(lockPath);
	try {
		if (fs.lstatSync(filePath, { throwIfNoEntry: false })?.isSymbolicLink()) {
			throw new Error(`Refusing to write through a symlink: ${filePath}`);
		}
		const text = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
		const data: T = text ? JSON.parse(text) : structuredClone(initial);
		change(data);
		// Owner-only, and "wx" so a file planted under this name is never written through.
		fs.rmSync(tempPath, { force: true });
		fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { mode: 0o600, flag: "wx" });
		fs.renameSync(tempPath, filePath);
	} finally {
		fs.rmSync(tempPath, { force: true });
		fs.rmSync(lockPath, { force: true });
	}
}
