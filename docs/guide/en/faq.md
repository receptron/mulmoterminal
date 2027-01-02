---
title: FAQ — how it compares to VS Code, Cursor, tmux, Claude Squad, Conductor
nav_title: FAQ
layout: default
parent: Comparisons
grand_parent: English
nav_order: 1
description: How it differs from VS Code, Cursor, tmux panes, Claude Squad and Conductor; whether your existing Claude Code sessions (resume) carry over; Windows support; token cost; and what to do when something breaks.
---

# Frequently asked questions
{: .no_toc }

The things people ask before trying it. Anything not here —
[Discussions](https://github.com/receptron/mulmoterminal/discussions) or
[Issues](https://github.com/receptron/mulmoterminal/issues).

<details open markdown="block">
  <summary>Contents</summary>
  {: .text-delta }
- TOC
{:toc}
</details>

---

## Switching over

### Do my existing Claude Code sessions carry over?

**Yes.** This is the single most common question.

It is the same `claude --resume`, reading **the same transcripts from your own disk**. Nothing is converted into a private format.

Point it at a directory you already work in and your history is there. **Nothing to migrate, nothing to redo, nothing to re-explain.**

One user, asked what convinced him to switch, answered:

> Just being able to carry over ClaudeCode's resume.

The same person also said he had assumed it *wouldn't* carry over, and would not have tried it at all on that assumption. If that was your reason for not trying it — it carries over.

### Can I go back if I don't like it?

**Yes.** It runs through `npx`, so there is nothing to uninstall: close it and it stops.

Sessions live in tmux, and settings live in `~/.mulmoterminal/` plus each project's `.mulmoterminal.json`. **Your own Claude Code settings, hooks and `CLAUDE.md` are not changed.** It adds two things of its own: its skills, as `mulmoterminal-…` folders in Claude Code's and Codex's skills folders (`~/.claude/skills/`, `~/.codex/skills/`), and a "trusted folder" mark in Claude Code's config for two folders MulmoTerminal itself uses, so Claude does not stop to ask about them. If you stop using MulmoTerminal, delete those skill folders; setting `MULMOTERMINAL_NO_SKILL_INSTALL` stops them being added.

### What happens to my hooks, MCP servers and CLAUDE.md?

**They keep working.** What gets launched is your own `claude` / `codex` CLI — not a wrapper, not a reimplementation.

So your hooks, MCP servers, `CLAUDE.md` and permission settings behave exactly as they did.

---

## How it compares

### How is this different from the VS Code Claude Code extension?

**Different jobs.** It isn't an either/or.

Keeping several agents apart by opening several **VS Code windows** is expensive: each window brings its own editor, language server, extensions and file watchers. An agent costs one process; an IDE costs a whole set.

Here the agents are processes on a server and the UI is **browser tabs**.

People who moved over still say "VS Code sometimes, mainly as a text editor." **A place to supervise agents** and **a place to read and write code** can be two different tools.

### How is this different from Cursor?

**Completion and inline editing are better in Cursor.** This does not try to replace that.

What this does is the step before: **which agent is waiting on you right now**. Put them side by side, colour them by state, and push to your phone when one blocks.

### Why not just split a terminal with tmux?

**tmux was built for terminals that don't ask questions.** `make` finishes quietly, `tail -f`
just runs — neither of them calls you. Agents do: they stop, ask permission, and wait. "Which of
these six is waiting on me" isn't a question tmux was designed to answer, and that isn't a flaw.
The question didn't used to exist.

Splitting itself is easy in tmux. The difference is what comes after.

- **State is visible as colour.** Six panes of scrolling text look identical. Which one has stopped and is waiting, and which one is still thinking, without reading any of it.
- **Watching many and reading one stop competing.** Split six ways and each pane is one sixth the size. Grid ↔ enlarge lets you scan everything, then blow one up and read it properly.
- **Your phone gets called.** You can leave the desk.

**tmux is underneath**, by the way. Close the browser or restart the server and the sessions are still running.

### How is this different from Claude Squad?

**The goal is genuinely close** — tmux plus git worktrees for several agents is the same idea.

The difference is how you see them. Claude Squad is a **TUI** and you look at one at a time. It stays inside the terminal, which makes it **noticeably lighter over SSH** — a real advantage.

This is a browser, showing several live screens at once. That costs you a browser.

### How is this different from Conductor or Nimbalyst (formerly Crystal)?

**They are desktop apps; this is a browser tab.** Conductor's diff review is more developed than
anything here, and being native they can feel faster. Nimbalyst has native phone apps. The cost of a desktop app is windows: people who
moved over from IDEs said that many windows ran them short of memory and all looked alike.

MulmoTerminal shows several live terminals in one tab, and you can watch and answer them from your
phone (→ [Using it from your phone](phone.html)). How these and other tools compare, and which one suits
which problem: [Open-source alternatives](alternatives.html).

---

## Running it

### Does it work on Windows?

**Yes.** Windows, macOS and Linux.

The tests run on Linux, macOS and Windows for every code change, and a wider Windows run (lint, typecheck, build and tests) runs every day. For session persistence on Windows, install [psmux](https://github.com/psmux/psmux) (a Windows version of tmux).

### On Windows, typing and pasting lag while other heavy jobs run. Why? {#windows-priority}

If you start MulmoTerminal from **Task Scheduler** (to have it run at sign-in), it runs at a lower
priority than the programs you start yourself: a scheduled task's default priority is 7, which Windows
runs as *below normal* — the same class as a video encode in the background. Every agent it starts
inherits that, so a busy machine serves your keystrokes last
([#3801](https://github.com/receptron/mulmoterminal/issues/3801)).

Give the task normal priority from PowerShell (replace the task name with yours), then restart the task:

```powershell
$task = Get-ScheduledTask -TaskName "MulmoTerminal"
$task.Settings.Priority = 5
Set-ScheduledTask -InputObject $task
```

Started from a terminal or a shortcut, MulmoTerminal already runs at normal priority, and none of this
applies.

### What do I need?

- **Node.js 24.15+**
- an agent CLI: `claude` by default, or another one such as `codex` if you [make it the default](agents.html#default-agent)
- `git` and `gh`, for worktrees, diffs and pull requests
- recommended: `tmux`, so sessions survive a server restart (on Windows, [psmux](https://github.com/psmux/psmux) 3.4.0+)

```bash
npx mulmoterminal@latest
# → http://localhost:34567
```

No install step. The full list, with how to install each one: [The CLIs it drives](getting-started.html#cli-tools).

### Can I run it on a remote box or VPS?

**You can, but it will not accept outside connections by default.**

The server listens on **loopback only** — so a malicious site you happen to open cannot drive your local Claude PTY.

To reach it from elsewhere, **SSH port forwarding** is the recommended route — the steps, logging the agents in on the server, and Docker are in [Run the server on another machine](remote.html). If you only want your phone, there is a separate path for that (→ [Using it from your phone](phone.html)).

---

## Cost

### Six agents means six times the token bill.

**It does.** Worth saying plainly.

But six agents in parallel describes what you are **already doing**. MulmoTerminal does not consume tokens of its own — it runs your `claude` / `codex`.

What it does add is **making the spend visible**:

- Claude's and Codex's **5-hour / 7-day usage limits** in the header (the **Usage gauge**, which you can turn off in Settings)
- the model, context used and tokens in each cell's header
- estimated cost for the session, today and this month in Settings

So you stop finding out after you've run out.

### Can I use cheaper or local models?

**Yes.** Register OpenRouter or any Anthropic-compatible gateway, and **pin a model per project**.

For fully local, `claude-ollama` works (→ [Local models with claude-ollama](claude-ollama.html)).

"This repo is fine on a cheap model, that one needs the best" is a per-directory setting.

### Is MulmoTerminal itself free?

**Yes — MIT.** Use it at work, fork it, whatever you need.

It sends nothing to us on its own. Only features you turn on yourself go through our server: using it from your phone and phone push (once you press **Connect** under **RemoteHost**), and a [shared app](shared-apps.html) you publish.

---

## Using it

### How many agents do people actually run?

Asking around, **one to six**, with the heaviest user at eight.

The surprising part: **not one person said they run more agents than before.** What they all said instead was that they can handle **the same number more easily**.

One of them dropped VS Code entirely while running **one to three** sessions. It is not a tool for raising the count — it's a tool for **not losing track**.

### Won't the notifications get exhausting?

**Each kind can be turned off separately.**

"Finished" and "waiting on you" are treated as different events, and each can have its own sound. Silencing the first and keeping the second is a common setup (→ [Notification sounds and phone push](notifications.html)).

### Can several agents work in the same repository?

**Yes — give each task its own git worktree.** A worktree is a separate copy of the repository on its own branch, so the agents do not edit the same files. MulmoTerminal runs one agent per worktree.

Diff, commit, push and **Open PR** are all reachable from inside the cell (→ [Isolating work in a git worktree](worktree.html)).

### Can I use it as an ordinary terminal?

**Yes — it's a terminal.** Every cell is a real terminal, and an agent is one of the things you can
put in one.

- **Shell**: pick it in an empty cell and choose a directory. You get your usual shell, with no
  model and nothing to configure.
- **Launch commands** run anything as a terminal that stays open — `yarn dev`, `htop`, `lazygit`,
  a `tail -f` you want to keep an eye on.
- The **one-agent-per-worktree** limit is on *agents* only. You can open a shell or `yarn dev` in
  a worktree an agent is working in, which is usually where you want them. With
  [`worktreeEnv`](config.html#worktree-env), each worktree gets its own port, so two dev servers
  do not fight over 3000.

So the grid ends up holding your whole working set, not just the agents — and the agents are the
cells that get colour, a chime and a phone push, because they're the ones that stop and ask.

### Which directory should I launch a cell in?

**The repository, when you are working on that project. The workspace, when you want the agent to have every GUI tool.** The workspace is the server's default working directory, printed as `Workspace: …` at startup. If you also use MulmoClaude, it is the workspace the two share, `~/mulmoclaude` by default.

- **In the workspace**, a Claude, Codex or Copilot session gets every GUI tool — drawing on the Canvas, working with collections — with nothing to register. The **WORKSPACE** chip at the start of the chip row takes you there.
- **In a project directory**, a session gets only the tools you turned on for that directory with the launcher's MCP toggles.
- **Antigravity, Grok, Muse and Cursor** get only what the directory turned on, even in the workspace.
- **A launch command** gets no GUI tools, even when the command is `claude`.

The details: [Which directory to launch in](basics.html#launch-dir).

### A cell I reopened came back without my latest conversation. Is it gone? {#cell-reopened}

**No — it is still on disk, under another session id.** When you move a conversation to the
background in Claude Code (the **←** key, "Your conversation moved to the background"), Claude Code
carries on under a **new** session id. Everything after that is written to the new one.

MulmoTerminal follows the new id when Claude Code tells the cell about the split, which Claude Code
2.1.332 and later do. The activity timeline, the conversation pane and the header then keep
up with the conversation, and reopening the cell resumes the new id. Until the moved conversation
takes its first turn, the new id holds nothing yet, so the cell keeps showing (and reopening keeps
resuming) the conversation from before **←**.

A split the cell did not hear about — one made before you upgraded MulmoTerminal, or under a Claude
Code that does not announce it — still leaves the cell on the old id. The activity timeline and the
conversation pane stop at the moment you pressed **←**, even while the terminal keeps running. And
once the terminal itself has ended — the machine restarted, or the cell was closed — reopening the
cell resumes the old id, and the conversation comes back as it was when you pressed **←**, with no
warning.

To get the rest back, open the launch form in that directory and pick the conversation that holds your later work under
**OR RESUME HERE** (or run `claude --resume <new id>`). The two share a start time; the old one
stopped a few seconds after the split, so the new one is the much larger of the two. Do not go by
the last-updated time: the old one can be written again when Claude Code exits and look newer.

This is Claude Code's behaviour, and it happens in any terminal: it is reported upstream as
[anthropics/claude-code#87984](https://github.com/anthropics/claude-code/issues/87984). Linking the
two transcripts is requested in
[anthropics/claude-code#85004](https://github.com/anthropics/claude-code/issues/85004).


### Can I run two versions of MulmoTerminal at once? {#two-versions}

**Not with the same `HOME`.** Every server started with the same `HOME` shares `~/.mulmoterminal`.
That includes a record of which conversation each cell moved to after a `/clear` or an in-session
`/resume`. Releases older than 13.1.0 delete that record when a session ends, and a newer server
sharing the folder then reopens the conversation the cell had left.

To try another version next to the one you use, start it with its own `HOME` (it then gets its own
tmux server and settings too). Going back to an older release on its own is fine: you get that
release's behaviour back, and nothing on disk is damaged.

### The scrollbar is gone, and I cannot select more than one screen in a Claude cell. Why? {#claude-fullscreen}

**Claude Code is running in its fullscreen renderer.** It draws on the alternate screen, which has
no scrollback: the wheel scrolls Claude's own view, while the terminal underneath does not move, so
there is no scrollbar and a selection stays on the visible screen.

Claude Code can turn this renderer on by itself when your settings do not name one. So
**MulmoTerminal starts Claude cells with it off unless you chose it**: when no Claude settings file
(`~/.claude/settings.json`, or the project's `.claude/settings.json` / `.claude/settings.local.json`)
has a `tui` key, and neither `CLAUDE_CODE_NO_FLICKER` nor `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` is
set, the cell gets `CLAUDE_CODE_NO_FLICKER=0`.

- To keep the classic renderer explicitly, add `"tui": "default"` to `~/.claude/settings.json`.
- To use the fullscreen renderer, add `"tui": "fullscreen"` (or run `/tui fullscreen` in Claude Code).
  MulmoTerminal then leaves it alone — and the scrollbar and long selections go with it. In return,
  text selected with the mouse in Claude's prompt can be deleted with Backspace or Delete.

Either change applies to a cell started after it; restart a running one with **Restart the agent**.

### Clicking a file link in a Codex reply opens Codex's own preview, not the right pane. Why? {#codex-file-links}

**Codex keeps the path to itself.** With its workspace feature (`tui_workspace`, on by default in
Codex 0.177), a link such as `[open the video](/path/to/out.mp4)` is shown as its label only. The
path is never written to the terminal, and a click on the label goes to Codex, which opens its own
side preview — for a video, that preview says it has nothing to show. MulmoTerminal never sees the
path, so it cannot open it in the right pane.

**Without changing anything**, open the right pane's Files view (the path in the cell header,
then **Browse files in the app**). Its **From the last reply** strip lists the files the
cell's latest reply named, and a click there opens one in the right pane, including a video or page
outside the cell's directory.

**To make the link itself work**, turn Codex's workspace feature off:

```toml
# ~/.codex/config.toml
[features]
tui_workspace = false
```

or, for one run, start Codex as `codex --disable tui_workspace`. The reply then reads
`open the video (/path/to/out.mp4)`, and clicking the path opens it in the right pane like any
other path in the terminal.

What that costs, before you change it:

- **Codex's own workspace view goes away**, including the side preview the link used to open.
- **`config.toml` applies to every Codex session on the machine**, including ones not running in
  MulmoTerminal.
- **The one-run flag meets Codex's background service.** Started with `--disable tui_workspace` while
  that service runs with the feature on, Codex asks whether to restart the service with the new
  setting; restarting it changes the other Codex sessions too. Choosing to run without the service
  this time affects only that session, and that choice is for that run only.

Changing `config.toml` applies to a Codex cell started after it; restart a running one with
**Restart the agent**.

### Voice input types "Thank you for watching" when I am not speaking. Why? {#voice-hallucination}

**Whisper invents a stock sentence when it is handed silence or noise.** Voice input sends every
stretch the browser judged loud enough, so background noise reaches the transcriber, and Whisper
fills it with phrases it saw often in training — "Thank you for watching", "ご視聴ありがとうございました".

You can let whisper.cpp skip the parts with no speech. Set `WHISPER_SERVER_EXTRA_ARGS` in the shell
that starts MulmoTerminal, or in the `.env` beside it, and restart MulmoTerminal:

1. Check that your `whisper-server` has speech detection: `whisper-server --help 2>&1 | grep -- --vad`
   should print a line.
2. Download a Silero speech-detection model from
   [ggml-org/whisper-vad](https://huggingface.co/ggml-org/whisper-vad).
3. `export WHISPER_SERVER_EXTRA_ARGS='--vad --vad-model /path/to/ggml-silero-v6.2.0.bin'`

- A path with spaces: write a JSON array, `'["--vad", "--vad-model", "/path with space/x.bin"]'`.
- Without a model, `--no-speech-thold 0.4` also helps (the default is `0.6`; lower treats more as
  silence).
- `--model`, `--host`, `--port` and the other flags MulmoTerminal sets are refused; the server log
  says `WHISPER_SERVER_EXTRA_ARGS ignored` and voice input runs as before.
- A flag your `whisper-server` does not accept can stop it from starting. If voice input stops
  working, remove the variable and restart.

---

## Other

### What does "Mulmo" mean?

**Short for multimodal.**

Though compared to siblings like [MulmoCast](https://mulmocast.com), MulmoTerminal is easily **the least multimodal of the family**. The name is a family matter.

### Who builds this, and will it still be here next year?

**[receptron](https://github.com/receptron) — [Satoshi Nakajima](https://x.com/snakajima) and [Isamu Arimoto](https://github.com/isamu).** The two have shipped open source together since 2015: a [GPU video engine](https://github.com/snakajima/videoshader) for iOS, an [animation runtime](https://github.com/swipe-org/swipe) that made manga move on phones, [takeout ordering](https://github.com/Nakajima-Foundation/ownplate) built for restaurants during COVID, then [SlashGPT](https://github.com/receptron/SlashGPT), [GraphAI](https://github.com/receptron/graphai) and [MulmoCast](https://github.com/receptron/mulmocast-cli).

Nobody can promise you a next year. What you can check is the record: these two were shipping open source together eight years before the current wave of AI tooling, and every one of those repositories is still up. It is MIT either way — **if we stop, you can carry on.**

### Something is broken. What now?

Type **`/mulmoterminal-bug-report`** in a session. The bundled skill hears the symptom, reads your **actual** config and version to check whether it is configuration or by design, searches existing issues, and only writes up what survives all of that (environment collected automatically, secrets masked).

For configuration questions, type **`/mulmoterminal-config`**. It tells you how things are set now and hands you to the skill that changes that area.

### Something is inconvenient. Where do I say so?

**Please tell us.** Several things on this page exist because someone said "this bit is annoying."

- [GitHub Discussions](https://github.com/receptron/mulmoterminal/discussions)
- [Issues](https://github.com/receptron/mulmoterminal/issues)
