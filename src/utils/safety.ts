import fs from "fs";
import os from "os";
import path from "path";
import { BB_DUMP_PATH, BB_FOLDER_PATH } from "./constants";
import { updateJsonFile } from "./store";

// A .bb folder can arrive with a repository or a download, so nothing in it is used automatically
// until the user has said the folder is theirs. The list lives outside any project.

type Env = Record<string, string | undefined>;
type TrustList = { trusted: string[] };

const listFile = (env: Env) =>
	path.join(env.BB_CONFIG_DIR || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "backbrain"), "trusted.json");

const real = (dir: string) => {
	try {
		return fs.realpathSync(dir);
	} catch {
		return path.resolve(dir);
	}
};

export function isTrusted(root: string, env: Env = process.env): boolean {
	try {
		const list: TrustList = JSON.parse(fs.readFileSync(listFile(env), "utf8"));
		return list.trusted.includes(real(root));
	} catch {
		return false;
	}
}

export function setTrust(root: string, trusted: boolean, env: Env = process.env): void {
	const file = listFile(env);
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	updateJsonFile<TrustList>(file, { trusted: [] }, (list) => {
		list.trusted = list.trusted.filter((dir) => dir !== real(root));
		if (trusted) list.trusted.push(real(root));
	});
}

/** Keep the notes of the project at `root` out of git and away from other users of the computer. */
export function protectMemory(root: string): void {
	const dir = path.join(root, BB_FOLDER_PATH);
	try {
		// "wx": only if missing, so a user who wants to commit their notes can empty the file.
		fs.writeFileSync(path.join(dir, ".gitignore"), "*\n", { flag: "wx" });
	} catch {
		// already there
	}
	for (const folder of [dir, path.join(root, BB_DUMP_PATH)]) {
		try {
			fs.chmodSync(folder, 0o700);
		} catch {
			// not ours to change
		}
	}
}

/** Text from a note, made safe to print: no control characters except newline and tab. */
export const printable = (text: string): string => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

/** Symlinks are skipped, so a note file can't point somewhere else on the disk. */
export const isPlainFile = (file: string): boolean => {
	try {
		return fs.lstatSync(file).isFile();
	} catch {
		return false;
	}
};
