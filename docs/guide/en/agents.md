---
title: Which coding agent
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 1
description: Every coding agent a MulmoTerminal cell can run — Claude Code, Codex, Antigravity, Grok, Muse, GitHub Copilot CLI and Cursor CLI — what each one needs installed, how it resumes a conversation, how it reaches the GUI tools, and how to run Claude Code through a backend or a command line of your own.
---

# Which coding agent

A cell runs **one agent**, chosen in the **Agent Picker** at the top of an empty cell. There are
seven agents to choose from, plus **Shell**, which is not an agent at all.

They are not interchangeable. Each keeps its conversations in its own place, so **only the agent
that wrote a conversation can continue it** — switching the picker changes which "or resume here"
list you see. And they get the GUI tools in three different ways, which is the part most worth
reading before you pick one.

---

## The seven agents at a glance {#at-a-glance}

| | Agent Picker | Command | Badge | How it gets the GUI tools | Model override |
|---|---|---|---|---|---|
| **Claude Code** | Claude *(default)* | `claude` | — | handed to the session | the Model picker, or a `providers` entry |
| **Codex** | Codex | `codex` | `cx` | handed to the session | `CODEX_MODEL` |
| **Antigravity** | Antigravity | `agy` | `agy` | a file in the directory | `ANTIGRAVITY_MODEL` |
| **Grok** | Grok | `grok` | `gk` | a file in the directory | `GROK_MODEL` |
| **Muse** | Muse | `muse` | `mu` | a plugin, per machine | `MUSE_MODEL` |
| **GitHub Copilot CLI** | Copilot | `copilot` | `cp` | handed to the session | `COPILOT_MODEL` |
| **Cursor CLI** | Cursor | `cursor-agent` | `cu` | a file in the directory, written when a Cursor cell starts there | `CURSOR_MODEL` |

Every command can be pointed elsewhere with `CLAUDE_BIN` / `CODEX_BIN` / `ANTIGRAVITY_BIN` /
`GROK_BIN` / `MUSE_BIN` / `COPILOT_BIN` / `CURSOR_BIN` — a pinned version, a wrapper, a path
outside `PATH`.

**What each one reports.** Three separate things, and the agents differ on each. The sound plays
(and the attention mark appears) for a cell you are not looking at; the push goes to your phone
([Mobile notifications](notifications.html)).

| | Status dot in the cell | Sound and push when a turn finishes | Sound and push when it stops on an approval prompt |
|---|---|---|---|
| **Claude Code** | working and waiting | yes | yes |
| **Codex** | working and waiting | yes | yes, once you trust its hook (below; not on Windows) |
| **Antigravity** | working and waiting (not on Windows) | yes (not on Windows) | no |
| **Cursor CLI** | working and waiting | yes | no |
| **GitHub Copilot CLI** | working only | yes | no |
| **Grok**, **Muse** | none | no | no |

For Antigravity and Cursor, "waiting" means the turn has ended. Neither can tell MulmoTerminal that
it has stopped on an approval prompt, so — as with Copilot — such a prompt waits in the cell without
a sound. Antigravity's reports come through a hook MulmoTerminal adds to `.agents/hooks.json` in the
directory. Grok and Muse cells run fine and simply stay quiet.

**Codex needs one answer from you** (not on Windows, where the hook is not used). The first Codex cell you open yourself, before the hook has
been trusted, shows **Hooks need review** in the terminal: choose **Trust all and continue** to
allow MulmoTerminal's hook. Codex remembers the answer, so later cells do not ask again. A Codex
session MulmoTerminal starts with a prompt already typed in (a collection action, a background chat)
gets no hook, so it never asks — and it does not report an approval prompt either. Without it, Codex still reports finished turns, but not an
approval prompt.

Nothing has to be installed for an agent you do not use. **An agent whose command is missing is
dimmed in the new-cell Agent Picker.** Pick it and the form says why it cannot start, links the
agent's official install guide, and keeps Start disabled; the others are unaffected. The check runs
once when MulmoTerminal starts, so **restart MulmoTerminal after installing one**. The same guide is
named when `npx mulmoterminal` refuses to start for a missing default agent.

---

## How each one gets the GUI tools {#gui-tools}

This is the real difference between them. "GUI tools" are MulmoTerminal's own MCP tools — the ones
that draw a chart in the Canvas, read the workspace's data, and so on, grouped as
`render` / `data` / `media` / `external`, plus `plugins` for the tools of plugins installed into the workspace.

There are **three ways**, and which one an agent uses depends on the agent's CLI. It is not a
setting you can change.

### 1. Handed to the session — Claude Code, Codex and Copilot

In the **workspace**, these three get **every tool** when the session starts. There is nothing to
register and nothing to switch on, so the launcher form does not show the tool-group toggles there.

In a **project directory** they get only the groups you switched on for that directory with the
launcher's MCP toggles.

### 2. A file in the directory — Antigravity, Grok and Cursor

These three cannot be handed the tools when they start. Each reads a **config file in the
directory** and gets only what that file registers — in the workspace too. MulmoTerminal keeps the
file in step with the directory's toggles:

- **Antigravity**: MulmoTerminal writes its JSON file and rewrites it whenever you flip a toggle.
  Servers you added yourself are left alone, and the file is kept out of `git status`.
- **Grok** reads `.grok/config.toml`, which is your file, so MulmoTerminal runs `grok mcp add`
  instead of editing it.
- **Cursor** reads `.cursor/mcp.json`. MulmoTerminal writes it **when a Cursor cell starts in that
  directory**, not when you flip the toggle. Cursor also ignores, without any message, a server it
  has not approved, so MulmoTerminal approves its own entries (`cursor-agent mcp enable`) as the
  cell starts. Your own entries are left as you wrote them, and the file is kept out of
  `git status` only when MulmoTerminal created it.

A toggle change reaches the **next** session started there, never one already running. With
Antigravity, Grok or Cursor picked, the four toggles stay visible in the launcher form even in the
workspace, because the directory's file is the only way these three get any GUI tools.

### 3. A plugin, per machine — Muse {#muse-plugin}

Muse cannot be handed the tools and has no per-directory config either. Its MCP servers come from
an installed **plugin**, and a Muse plugin is installed **for the whole machine**, not for one
directory.

So MulmoTerminal installs **one plugin holding all four tool groups**, and each session gets only
the groups its directory switched on. A group the session did not switch on shows up with **no
tools** rather than as an error.

Two things worth knowing:

- **The plugin is machine-wide.** It appears in `muse plugins list` for every Muse session on the
  machine, including ones MulmoTerminal did not start; those get no tools from it. Remove it with
  `muse plugins remove mulmoterminal`; the next Muse cell installs it again.
- **Muse's plugin support is an experimental feature of Muse itself.** If a future Muse build
  renames or drops it, a Muse cell still starts — it just has no GUI tools, and shows one warning.

---

## Resuming a conversation {#resume}

**OR RESUME HERE** lists conversations in the current directory *for the agent the picker has
selected*. Each agent keeps its own store, so the lists never mix.

| | Where the conversation lives |
|---|---|
| Claude Code | its own transcript directory |
| Codex | a rollout file it writes per session |
| Antigravity | its own conversation store |
| Grok | its own store, keyed by directory |
| Muse | a SQLite session index plus a session log |
| GitHub Copilot CLI | `~/.copilot/session-state/<id>/`, with a machine-wide SQLite index |
| Cursor CLI | `~/.cursor/projects/<slug>/agent-transcripts/<id>/` |

**A resumed Muse session keeps its GUI tools.** It is resumed in the same directory it ran in, so
the tools that directory switched on come back with the conversation.

**A resumed Muse session gets no starting prompt.** When MulmoTerminal starts a session with a
prompt already typed in (a collection action, a background chat), Muse accepts it only on a new
session, not on a resume.

---

## The header badges

A non-Claude cell wears a short badge (`cx`, `agy`, `gk`, `mu`, `cp`, `cu`) so you can tell at a glance what a
cell is running. Beside it the header shows the model and how full the context is, and the
up/down arrows are the session's token usage.

For Muse the context reading is the **last completed call**, so it goes down again after a
compaction.

---

## Shell is not an agent

**Shell** starts your OS default shell (`$SHELL`). Nothing to install, nothing to configure, no
conversation and no GUI tools.

The **launch commands** below the picker are the same idea: they run **the command line you wrote,
verbatim**. MulmoTerminal does not read that command — so a launch command whose text is `claude`
is a terminal with Claude Code in it, **not** an agent session: no session id, no resume, no GUI
tools, no badge. The Agent Picker is what starts an agent.

---

## Running Claude Code differently {#claude-variants}

Two things widen what "Claude" means, and both are Claude-only.

### A different backend or model — `providers`

A `providers` entry in `~/.mulmoterminal/config.json` registers any **Anthropic-compatible**
backend — OpenRouter, Moonshot, a local Ollama bridge, a company gateway — and it then appears in
the Model picker beside Anthropic's own models. A directory can pin its own `provider` / `model` so
a project always runs on the same one.

Full setup, the measured pass rates of the built-in model list, and the misconfigurations that are
hard to diagnose from inside a session: [Providers and models](providers.html).

### Your own command line — `customAgents`

A `customAgents` entry is **your** way of starting Claude Code — a wrapper script, a pinned binary,
`ollama launch claude --model … --` — and it appears in the Agent Picker beside the built-in ones.
Claude Code's whole argv is appended to what you wrote, so the session still resumes, still reports
cost, and still gets the GUI tools. Add one in the config file, or in **Settings → Models and backends**,
where it reaches the Agent Picker at once.

This is what separates it from a launch command: the entry declares `agent: "claude"`, so
MulmoTerminal knows which CLI's arguments to append. **Only Claude is supported** — an entry for
another agent is not a label that would work.

See [Configuration](config.html#custom-agents) for the entry shape.

---

## Starting without Claude Code {#default-agent}

`npx mulmoterminal` refuses to start when it cannot find `claude`. That is deliberate — Claude Code
is what almost every installation runs, and starting silently on some other agent would leave you
guessing which one answered. But if you work in Codex or Copilot and have never installed Claude
Code, you need to tell it so.

**Declare a default agent and the check follows your declaration instead.** Either of these works:

```bash
npx mulmoterminal --agent codex
```

`~/.mulmoterminal/config.json`:

```json
{ "defaultAgent": "codex" }
```

Or pick it in **Settings → Models and backends → Default agent**, which writes the same key; an agent this
machine cannot start is shown there but cannot be picked, since saving it would stop the next
launch.

The flag wins over the file, and the flag is not written back — it is a statement about one launch.
Valid names are the seven agent ids: `claude`, `codex`, `antigravity`, `grok`, `muse`, `copilot`,
`cursor`.

Declaring one changes exactly two things:

1. **Start-up checks that agent instead of Claude Code.** It is still *required* — you named it, so
   a machine without it cannot do what you asked, and being told beats an empty grid. A missing one
   names the command it looked for and the `<AGENT>_BIN` variable that overrides it.
2. **A new cell opens on that agent.** The Agent Picker starts there rather than on Claude.

### What it does NOT change {#default-agent-not}

**Cells you have already saved keep the agent they were saved with.** A grid cell records its agent
only when it is *not* Claude, so a Claude cell is stored as the absence of that field — which means
"Claude", permanently, however you later set `defaultAgent`. Changing this setting never re-points
an existing cell, and a browser that has already used the Agent Picker keeps the choice it
remembers.

That is why this is called the *default* agent rather than *the* agent: it seeds new things.

### `CLAUDE_BIN` is honoured {#claude-bin}

If you keep Claude Code somewhere that is not on `PATH`, set `CLAUDE_BIN` to its full path and
the start-up check finds it there. Every agent has the same override — `CODEX_BIN`, `GROK_BIN`,
`CURSOR_BIN` and so on.

---

## Links

- [Basics — how to read the screen](basics.html) — the launcher form, cell by cell
- [Providers and models](providers.html) — backends for Claude sessions
- [Configuration](config.html) — every setting, including `customAgents`
- [Canvas and the GUI panel](features.html) — what the GUI tool groups actually do
