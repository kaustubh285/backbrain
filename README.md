# Backbrain

[![npm version](https://img.shields.io/npm/v/backbrain)](https://www.npmjs.com/package/backbrain) [![npm downloads](https://img.shields.io/npm/dm/backbrain)](https://www.npmjs.com/package/backbrain) [![license](https://img.shields.io/npm/l/backbrain)](LICENSE)

**Your AI knows _why_ you built it that way.**

Backbrain keeps a short decision log (what, why, how) of your projects. Claude Code writes to it as you work and reads it when a new session starts. It is plain JSON on your machine, and you can read, search and add to it yourself.

![Claude Code records why Redis was removed, and a new session explains it](https://raw.githubusercontent.com/kaustubh285/backbrain/main/images/demo.gif)

<sub>Real output from two sessions in a made-up project, drawn by [demo/record.py](demo/record.py). Extra flags that keep the demo isolated are not shown.</sub>

## Get started

Needs Node.js 20.12 or newer, and git.

```bash
npm install -g backbrain   # or: bun add -g backbrain
cd your-project            # or a folder that holds all your projects
bb init
bb setup claude
```

Restart Claude Code and work as usual.

## What `bb setup claude` does

- Registers Backbrain as an MCP server, so Claude can search and add notes.
- **Recall:** a new session starts with the five latest notes about the project.
- **Decision log:** after a turn with real changes, Claude writes a what / why / how note.

Both hooks only act in folders you trust. `bb init` trusts the folder it creates; for a `.bb/` that already existed, run `bb trust` there.

| To | Do this |
|---|---|
| Turn recall off for a session | `BB_RECALL=off claude` |
| Turn the decision log off for a session | `BB_DECISION_LOG=off claude` |
| Remove both hooks | `bb setup claude --remove` |

## Use it yourself

```bash
bb note -d "move auth to passkeys"        # an idea
bb note -b "payment form fails on Safari" # a bug
bb s why did we drop redis                # ask in plain words
```

| Command | What it does |
|---|---|
| `bb init` | Create `.bb/` here and choose which git details to record |
| `bb note <message>` | Save a note. Tags: `-n` note, `-d` idea, `-t` task, `-b` bug, `-l` link, `-i` important, `--tag <name>` |
| `bb note -m` | Write a longer note in your editor |
| `bb s <question>` | Search. The topic counts most; recency, branch and folder settle close calls |
| `bb trust` | Mark existing notes as yours (`--remove` to undo) |
| `bb config` | Show or change settings |
| `bb setup claude` | Connect Claude Code |
| `bb reset` | Delete all notes and sessions |

## Where your notes live

In `.bb/dumps/`, one JSON file per month. There is no server or account. `.bb/` is readable only by you and ignored by git; to commit your notes, empty `.bb/.gitignore`.

Backbrain itself sends nothing anywhere. Notes that an AI assistant recalls or searches become part of its conversation, and so go to that assistant's provider. Only trust a folder whose notes you, or people you trust, wrote.

## Other AI tools

Cursor, Zed, Claude Desktop and other MCP clients can search and add notes. Add this to the client's MCP settings:

```json
{
  "mcpServers": {
    "backbrain": { "command": "bb", "args": ["mcp-server"] }
  }
}
```

The automatic hooks are for Claude Code only.

## Development

```bash
git clone https://github.com/kaustubh285/backbrain
cd backbrain
bun install
bun test
bun run build && npm link
```

Coming from `flux-cap`? Your `flux` commands still work; `bb` is the new name, and `bb note` replaces `flux dump`.

Feedback and issues are welcome. Backbrain is a personal project, built bit by bit. MIT licensed.
