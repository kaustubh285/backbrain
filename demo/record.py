#!/usr/bin/env python3
"""Records images/demo.gif: two real Claude Code sessions in a made-up project.

Needs: bb on PATH, a signed-in claude, git and Pillow. Your own settings and notes are not used.
    python3 demo/record.py            # run the sessions, then draw the GIF
    python3 demo/record.py --redraw   # draw again from the last run
"""
import json, os, shutil, subprocess, sys, tempfile, textwrap
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CAPTURE = Path(tempfile.gettempdir()) / "bb-demo-capture.json"
DECIDE = ("Remove Redis from docker-compose.yml. We only cached the product list, Postgres serves it "
          "in 4 ms, and Redis costs $30 a month. Reply in one short sentence.")
ASK = "Why did we drop Redis? Answer in one or two sentences."


def record():
    work = Path(tempfile.mkdtemp()) / "shop"
    work.mkdir()
    env = {k: v for k, v in os.environ.items() if not k.startswith(("BB_", "BACKBRAIN_"))}
    env["BB_CONFIG_DIR"] = str(work.parent / "config")
    run = lambda *a: subprocess.run(a, cwd=work, env=env, check=True, capture_output=True,
                                    text=True, stdin=subprocess.DEVNULL, timeout=240).stdout
    run("git", "init", "-q")
    (work / "docker-compose.yml").write_text(
        "services:\n  app:\n    build: .\n  db:\n    image: postgres:17\n  cache:\n    image: redis:7\n")
    run("bb", "init", "-y")

    hook = lambda name: [{"hooks": [{"type": "command", "command": f"bb hook {name}"}]}]
    settings = json.dumps({"hooks": {"SessionStart": hook("claude-session-start"), "Stop": hook("claude-stop")}})
    mcp = json.dumps({"mcpServers": {"backbrain": {"command": "bb", "args": ["mcp-server"]}}})
    claude = lambda prompt, *extra: run(
        "claude", "-p", prompt, "--model", "sonnet", "--setting-sources", "project,local",
        "--settings", settings, "--strict-mcp-config", "--output-format", "stream-json", "--verbose", *extra)
    texts = lambda out: [b["text"] for line in out.splitlines() for e in [json.loads(line)]
                         if e.get("type") == "assistant" for b in e["message"]["content"] if b["type"] == "text"]

    first = claude(DECIDE, "--mcp-config", mcp, "--tools", "Read,Edit", "--permission-mode", "acceptEdits",
                   "--allowedTools", "mcp__backbrain__add_note")
    notes = [n for f in (work / ".bb/dumps").glob("*.json") for n in json.loads(f.read_text())["dumps"]]
    assert notes, "the decision-log hook saved no note"
    assert "redis" not in (work / "docker-compose.yml").read_text(), "Redis was not removed"
    # No tools in the second session: the answer can only come from the recalled note.
    second = claude(ASK, "--tools", "")
    data = {"done": texts(first)[0], "note": notes[-1]["message"], "answer": texts(second)[-1]}
    CAPTURE.write_text(json.dumps(data, indent=2))
    shutil.rmtree(work.parent)
    return data


BG, FG, DIM, GREEN, CYAN = "#16181d", "#e6e6e6", "#7d8590", "#7ee787", "#79c0ff"
W, H, PAD, LINE, COLS = 880, 500, 22, 23, 82


def draw(data):
    font_file = subprocess.run(["fc-match", "-f", "%{file}", "monospace"],
                               capture_output=True, text=True, check=True).stdout
    font = ImageFont.truetype(font_file, 16)
    frames, times, screen = [], [], []

    def frame(ms):
        image = Image.new("RGB", (W, H), BG)
        pen = ImageDraw.Draw(image)
        for i, (text, colour) in enumerate(screen[-((H - 2 * PAD) // LINE):]):
            pen.text((PAD, PAD + i * LINE), text, font=font, fill=colour)
        frames.append(image)
        times.append(ms)

    wrap = lambda text: [l for para in text.split("\n") for l in (textwrap.wrap(para, COLS) or [""])]

    def command(text):
        lines = textwrap.wrap(f"$ {text}", COLS, subsequent_indent="    ")
        for line in lines:
            screen.append(("", GREEN))
            for i in range(4, len(line) + 4, 4):
                screen[-1] = (line[:i], GREEN)
                frame(45)
        frame(500)

    def say(text, colour, ms):
        screen.extend((line, colour) for line in wrap(text))
        frame(ms)

    say("# You make a decision", DIM, 900)
    command(f'claude -p "{DECIDE.split(" Reply")[0]}"')
    say(data["done"], FG, 1800)
    say("", FG, 100)
    say("# Backbrain had Claude write down why", DIM, 700)
    command("bb s redis")
    say(data["note"], CYAN, 4500)
    screen.clear()
    say("# Later: a brand new session", DIM, 900)
    command(f'claude -p "{ASK.split(" Answer")[0]}"')
    frame(900)
    say(data["answer"], FG, 6000)

    out = ROOT / "images/demo.gif"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=times, loop=0, optimize=True)
    print(f"{out} {out.stat().st_size // 1024} KB, {len(frames)} frames, {sum(times) / 1000:.0f} s")


data = json.loads(CAPTURE.read_text()) if "--redraw" in sys.argv else record()
print(json.dumps(data, indent=2))
draw(data)
