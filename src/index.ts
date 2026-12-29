#!/usr/bin/env node
import { Command } from "commander";
import packageJson from "../package.json";
import { configCommand } from "./commands/config.command";
import { claudeStopHookCommand } from "./commands/hook.command";
import { claudeSessionStartHookCommand } from "./commands/recall.command";
import { handleBrainDump } from "./commands/dump.command";
import { setupCommand } from "./commands/setup.command";
import { initBBCommand, resetBBCommand } from "./commands/init.command";
import { searchBrainDumpCommand } from "./commands/search.command";
import { mcpServerCommand, mcpSetupCommand } from "./mcp-config";
const program = new Command();

program
	.name(`bb`)
	.description("Backbrain: keep a running memory of your work, searchable from the CLI and readable by your AI")
	.version(packageJson.version)
	.helpCommand(false);

// The three commands people need. Everything else is hidden and listed by `bb help --all`.
program
	.command("setup [tool]")
	.description("Get started: create the notes folder and connect Claude Code")
	.option("--remove", "Turn off automatic recall and the decision log")
	.action(setupCommand);

program
	.command("i", { hidden: true })
	.alias("init")
	.option("-y, --yes", "Accept all default options for initialization")
	.description("Initialize BackBrain in the current repository")
	.action(initBBCommand);

program
	.command("reset", { hidden: true })
	.description("Resets BackBrain in the current repository")
	.action(resetBBCommand);


program
	.command("note [message...]")
	.alias("n")
	.option("-m, --multiline", "Enable multiline input mode")
	.option("-n, --notes", "Tag as note")
	.option("-i, --important", "Tag as important")
	.option("-d, --ideas", "Tag as idea")
	.option("-t, --tasks", "Tag as task")
	.option("-b, --bugs", "Tag as bug")
	.option("-l, --links", "Tag as link")
	.option("-a, --ai", "AI-generated note")
	.option("--tag [custom]", "Add custom tag")
	.description("Save a note")
	.action(async (message, options) => {
		await handleBrainDump(message, options);
	});

// Legacy alias for backwards compatibility (deprecated)
program
	.command("d [message...]", { hidden: true })
	.alias("dump")
	.option("-m, --multiline", "Enable multiline input mode")
	.option("-n, --notes", "Tag as note")
	.option("-i, --important", "Tag as important")
	.option("-d, --ideas", "Tag as idea")
	.option("-t, --tasks", "Tag as task")
	.option("-b, --bugs", "Tag as bug")
	.option("-l, --links", "Tag as link")
	.option("-a, --ai", "AI-generated note")
	.option("--tag [custom]", "Add custom tag")
	.description(
		"[DEPRECATED] Use 'bb note' instead. Add a note with a message.",
	)
	.action(async (message, options) => {
		await handleBrainDump(message, options);
	});

program
	.command("search [query...]")
	.alias("s")
	.option("--ai", "Output in AI-optimized format for MCP server")
	.description("Search your notes in plain words")
	.action((query?: string[], options?: { ai?: boolean }) => {
		searchBrainDumpCommand(query ? query : [""], false, undefined, null, options?.ai || false);
	});

// .alias("cfg")
program
	.command("config [data...]", { hidden: true })
	.description(
		"Update configuration fields. Example: bb config search.limit 10",
	)
	.action(configCommand);


program
	.command("mcp-config", { hidden: true })
	.description("Help configure MCP server for Backbrain")
	.action(async () => {
		await mcpSetupCommand();
	});

program
	.command("mcp-server", { hidden: true })
	.description("Start MCP server (used internally by IDEs)")
	.action(async () => {
		mcpServerCommand();
	});

const hook = program.command("hook", { hidden: true }).description("Hooks run by AI assistants (used internally)");
hook.command("claude-stop").action(claudeStopHookCommand);
hook.command("claude-session-start").action(claudeSessionStartHookCommand);

program
	.command("help [command]", { hidden: true })
	.option("--all", "List every command")
	.action((name?: string, options?: { all?: boolean }) => {
		const found = program.commands.find((c) => c.name() === name || c.aliases().includes(name ?? ""));
		if (found) return found.help();
		program.outputHelp();
		if (options?.all) {
			console.log(`
More commands:
  init                 Create the notes folder, choosing what git details to record
  config [key value]   Show or change settings
  reset                Delete all notes
  mcp-config           Settings for other AI tools`);
		}
	});

program.addHelpText("after", "\nMore commands: bb help --all");

program.parse(process.argv);
