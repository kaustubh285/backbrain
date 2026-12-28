import { findBBRoot } from "../utils/lib";
import { printable, protectMemory, setTrust } from "../utils/safety";

export function trustCommand(options: { remove?: boolean }) {
	const root = findBBRoot(process.cwd());
	if (!root) {
		console.log("No .bb directory here or above. Run 'bb init' first.");
		process.exit(1);
	}
	setTrust(root, !options.remove);
	if (options.remove) {
		console.log(`No longer trusted: ${printable(root)}`);
		return;
	}
	protectMemory(root);
	console.log(`Trusted: ${printable(root)}\nNotes here are now recalled when a session starts.`);
}
