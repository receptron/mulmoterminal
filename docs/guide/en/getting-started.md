---
title: Getting started — from zero to running
layout: default
parent: Essentials
grand_parent: English
nav_order: 1
description: Everything needed to get MulmoTerminal running, on one page — opening a terminal, installing Node.js, Claude Code and git / gh on macOS and Windows, the start command, and what to do when it does not work. Written so a non-engineer can reach a running grid.
---

# Getting started — from zero to running
{: .no_toc }

**This page takes you from nothing installed to a running MulmoTerminal.** No prior
command-line experience assumed — work down the page and you will get there.

<details open markdown="block">
  <summary>Contents</summary>
  {: .text-delta }
- TOC
{:toc}
</details>

---

## Start it right now

If you already have **Node.js 24.15+** and the **`claude`** command, this is the whole thing
(no Claude Code? see [Starting without it](agents.html#default-agent)):

```bash
npx mulmoterminal@latest
```

A browser opens on `http://localhost:34567`. To stop it, press **Ctrl + C** in the terminal
you ran it from — or, if you can no longer find that terminal, run `npx mulmoterminal@latest stop`
in any other one.

- It worked → [First things to do](#first-run)
- It printed something and stopped → [When it doesn't work](#troubleshooting)
- You don't know whether you have those two → keep reading

{: .note }
> **There is nothing to install.** `npx` downloads and runs in one step, so MulmoTerminal
> itself never gets installed on your machine. If you don't like it, close it and you're done.

---

## The words on this page

| Name | What it is | Why you need it |
|---|---|---|
| **Terminal** | The window where you type commands — "Terminal" on macOS, "PowerShell" on Windows | Everything below starts by pasting one line into it |
| **Node.js** | The runtime that JavaScript programs run on. It brings the `npm` and `npx` commands with it | MulmoTerminal itself runs on it |
| **Claude Code** | Anthropic's AI coding agent — the `claude` command | **What MulmoTerminal runs in a cell by default** — [six others](agents.html) can run there too |
| **git** | The tool that tracks changes to files | Worktree isolation, per-cell branch, diffs and commits |
| **GitHub** / **`gh`** | Where git projects live online, and its official command | The PRs & Issues view and one-click PR creation |

**MulmoTerminal is not an AI.** It is a cockpit that runs many copies of *your* `claude` and
shows you which one is waiting on you.

What to install, in order, and what you lose without each:

| | Without it | Step |
|---|---|---|
| **Node.js 24.15+** | It won't start | [Step 1](#step1) |
| **Claude Code** | It won't start — unless you declare a different [default agent](agents.html#default-agent), which is then what gets checked | [Step 2](#step2) |
| git / gh | It starts. You lose worktrees, diffs and the PR features | [Step 3](#step3) |
| tmux | It starts. Sessions don't survive a server restart | [Step 3](#step3) |

---

## Step 0 — open a terminal {#step0}

**macOS** — press `Command + Space`, type `Terminal`, press Enter.

**Windows** — press the Start button, type `PowerShell`, press Enter.
([Windows Terminal](https://aka.ms/terminal) from the Microsoft Store works too.)

From here on, anything in a code box is meant to be **pasted into that window, then Enter**.
If terminals are new to you, Claude Code's own
[terminal guide](https://code.claude.com/docs/en/terminal-guide) walks through the basics.

{: .note }
> **Wary of pasting commands into a black window?** Good instinct — keep it. Every command
> here comes from the official site for that tool, and each step links to it. Compare before
> you paste.

---

## Step 1 — install Node.js {#step1}

**What for:** MulmoTerminal runs on it, and it brings the `npx` command.
**Version needed:** **24.15 or newer** — the current official LTS build meets it.

### Check first

```bash
node -v
```

If that prints `v24.15.0` or higher, skip this step. If it says `command not found` or shows
a lower number, carry on.

Started on an older Node, MulmoTerminal stops with a large **NODE TOO OLD** banner and, when it
can tell how that Node was installed (Homebrew, nodebrew, nvm, Volta, fnm, mise, asdf, Scoop,
nvm-windows), the commands that upgrade it there.

### macOS

Open [nodejs.org/en/download](https://nodejs.org/en/download), take the **LTS**
**macOS Installer (.pkg)**, and run it. Click through the prompts.

With Homebrew, `brew install node` does the same thing ([brew.sh](https://brew.sh)).

### Windows

Open [nodejs.org/en/download](https://nodejs.org/en/download), take the **LTS**
**Windows Installer (.msi)**, and run it.

Or from PowerShell:

```powershell
winget install -e --id OpenJS.NodeJS.LTS
```

{: .warning }
> **Close the terminal and open a new one afterwards.** A terminal that was already open
> won't see the new `node` — this bites people on Windows in particular.

### Confirm

```bash
node -v
npm -v
```

Two version numbers means you're done.

---

## Step 2 — install Claude Code and log in {#step2}

**What for:** the agent a cell runs by default, and by default the one thing
MulmoTerminal refuses to start without — unless you name a different
[default agent](agents.html#default-agent), which is then what it checks for instead.

{: .warning }
> **This one costs money.** Claude Code needs a **Pro, Max, Team or Enterprise** plan, or a
> **Console (API)** account. **The free Claude.ai plan does not include Claude Code.**
> MulmoTerminal itself is free (MIT) and charges you nothing.
> → [how token cost works](faq.html)

### Install

The install Anthropic recommends is the native one — it doesn't depend on Node.js.

**macOS**

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

**Windows (PowerShell)**

```powershell
irm https://claude.ai/install.ps1 | iex
```

Package managers install the same binary:

| Where | Command |
|---|---|
| Homebrew (macOS) | `brew install --cask claude-code` |
| winget (Windows) | `winget install Anthropic.ClaudeCode` |
| npm (any OS) | `npm install -g @anthropic-ai/claude-code` |

→ Official instructions: [Claude Code setup](https://code.claude.com/docs/en/setup)

### Log in

```bash
claude
```

A browser opens — follow the prompts. Type `/exit` when you want to leave the session.

### Confirm

```bash
claude --version
```

A version number means you're done. If it errors, `claude doctor` will say why
(→ [quickstart](https://code.claude.com/docs/en/quickstart)).

---

## Step 3 — install git and gh {#step3}

**Skip this if you're in a hurry** — MulmoTerminal starts without them, you just lose those
features. But these two are what make the actual point of the app possible: several agents
on one repository without stepping on each other.

| Command | What it unlocks |
|---|---|
| `git` | [worktree isolation](features.html), each cell's branch / unsaved-dot / diff panel, the PR footer |
| `gh` | the [cross-repo PRs & Issues view](github.html) and one-click PR creation from a cell |
| `tmux` (recommended) | [session persistence](features.html) — terminals survive a server restart |

### git

- **macOS** — run `xcode-select --install` (or `brew install git`)
- **Windows** — installer at [git-scm.com/downloads/win](https://git-scm.com/downloads/win)

```bash
git --version
```

### gh (GitHub CLI)

`gh` is [GitHub](https://github.com)'s official command, so it needs a GitHub account —
create one at [github.com](https://github.com) if you don't have one.

- **macOS** — `brew install gh`
- **Windows** — `winget install -e --id GitHub.cli`
- Anywhere — [cli.github.com](https://cli.github.com)

Then log in:

```bash
gh auth login
gh auth status
```

MulmoTerminal **uses that `gh` login as-is** — no access token is stored anywhere by it.

### tmux (recommended)

- **macOS** — `brew install tmux`
- **Linux** — `sudo apt install tmux`
- **Windows** — `winget install -e --id marlocarlo.psmux`. [psmux](https://github.com/psmux/psmux) is a native
  Windows tmux that installs itself as `tmux.exe`; use **3.4.0 or newer** (`tmux -V` shows the
  psmux version on its second line). Without it everything still works; sessions just don't
  survive a server restart. Details: [psmux on Windows](https://github.com/receptron/mulmoterminal#psmux-on-windows)

Use the **latest tmux** (3.8 as of 2026-10-10); older versions are not supported. Some things
MulmoTerminal asks tmux for, such as restoring bracketed paste after a reload, need 3.7 or newer. A
distribution's package is often older, so run `tmux -V` and, if it is, take a newer build from
[tmux releases](https://github.com/tmux/tmux/releases).

---

## Step 4 — start it {#step4}

```bash
npx mulmoterminal@latest
```

- The first run spends a few tens of seconds downloading
- It prints `✓ MulmoTerminal is ready` and opens your browser
- If nothing opens, go to `http://localhost:34567` yourself
- **Stop it with Ctrl + C** — closing the browser tab does not stop the server
- **Lost that terminal?** Either stop it from the browser — **Settings → Quit MulmoTerminal** —
  or run `npx mulmoterminal@latest stop` in any other terminal. Both stop every running server,
  which is also what you want before starting a newer version. To stop just one of several, add
  its port: `npx mulmoterminal@latest stop --port 34568`

Options worth knowing:

| To do this | Add |
|---|---|
| Use a different port | `--port 8080` |
| Open in a specific folder | `--cwd ./my-project` |
| Don't open the browser | `--no-open` |
| See everything | `--help` |

---

## First things to do {#first-run}

What you're looking at is **the grid**. One cell is one agent. Empty cells show the
**launcher form**.

![The launcher form in an empty cell](../images/grid-launch-form.png)

1. Pick **Claude**
2. Type the folder you want to work in under **WORKING DIRECTORY**
3. Press the play button

That's your first agent. Do the same in the next cell for a second one. The cell's colour
tells you where it is: working = blue, waiting for your input = amber, finished = green ring.

**If you already use Claude Code:** this is the same mechanism as `claude --resume`, reading
**the transcripts already on your disk**. Point it at a directory you work in and your
history is there. Nothing to migrate, nothing to re-explain.

→ How to read the screen: [Basics](basics.html). How people actually run it: [Scenarios](scenarios.html).

---

## Check your machine — `init` {#init}

One command reports what is missing. It is idempotent — run it as often as you like.

```bash
npx mulmoterminal@latest init
```

- Reports your Node version and `claude` / `git` / `gh` / `glab` / `tmux` / `codex` /
  `ffmpeg` / `ollama` as **`✓` (found), `✗` (required, missing), `○` (optional)** — plus, on
  Linux, whatever this host opens a file dialog with
- Compares Node with the latest LTS of the same major, and Claude Code with its `stable` release
  on npm; when either is behind, prints the command that updates it. Offline, it says it could not
  check and carries on
- Seeds the launcher's **directory presets** from your Claude Code history
- Writes `~/.mulmoterminal/config.json`, keeping your other settings
- With `claude` installed, offers to hand off to the `/mulmoterminal-config` skill

It is also the fastest way to find out why a start failed.

---

## When it doesn't work {#troubleshooting}

| What you see | Cause and fix |
|---|---|
| `command not found: node` / `npx` | Node.js isn't installed, or the terminal predates the install → [Step 1](#step1) |
| `Claude Code CLI not found (looked for "claude").` | `claude` is missing, or not on your PATH and not named by `CLAUDE_BIN` → [Step 2](#step2). Check with `claude --version`. Using a different agent? [Declare it](agents.html#default-agent) and this check is skipped |
| `ERR_MODULE_NOT_FOUND` | **A corrupted npx cache**, not a bug in the package. An interrupted first `npx` install leaves a half-unpacked entry behind. **The launcher prints the exact removal command** — run it, then `npx mulmoterminal@latest` again |
| `Port 34567 is already in use.` | It is probably already running — try `http://localhost:34567` first. To really run a second one, `--port <number>` |
| It asks `MulmoTerminal is already running` | Two at once is **not supported** — they share `~/.mulmoterminal` and can overwrite each other's session state. Answer `N` and use the one that's running |
| The browser never opens | Open `http://localhost:34567` by hand; it's the same thing |
| Windows: an auto-run prompt is typed but never sent, or pressing Esc twice does nothing | psmux older than 3.4.0 — the server log warns about it. `winget upgrade -e --id marlocarlo.psmux` |
| The UI loads but a cell won't start | Check the directory exists, and that [Step 2](#step2)'s login went through |
| Windows says there's no tmux | Expected — it runs without persistence. For persistence, install psmux (see [Step 3](#step3)) |

If none of that explains it, type **`/mulmoterminal-bug-report`** in any session. The bundled
skill hears the symptom out, checks your real config and version to see whether it is
configuration or by design, searches the existing issues, and only helps you file one if
none of that explains it — environment collected, secrets masked.

Not broken, just unsure how something works? Press the **help** icon in the toolbar (next to the
gear), or type **`/mulmoterminal-help`** in any session: a terminal opens where the agent answers
questions about MulmoTerminal — features, the screen, settings, what is new — from the guide,
changelog and source shipped with your version, naming where each fact was checked.

---

## Once you're running {#for-power-users}

Everything below is for after the first launch.

### Typing `npx` every time

A global install gives you a plain `mulmoterminal` command:

```bash
npm install -g mulmoterminal
mulmoterminal
```

It **does not auto-update** — you get a notice at startup when a new version ships, and
`npm install -g mulmoterminal@latest` applies it. `npx mulmoterminal@latest` always fetches
the newest instead. Set `MULMOTERMINAL_NO_UPDATE_CHECK=1` to silence the notice.

### After upgrading — "What's new" {#whats-new}

The first time you open the app in a browser after starting a newer version, a **What's new**
window appears. It lists what changed between the version you used last and the one you are on
now, newest first. It is the same text as each release's setup guide, sorted into three parts:

- **New features** — what you can do now, and how to try it
- **What looks different** — buttons or views that moved or changed how they look
- **Under the hood** — changes you cannot see but may notice, such as speed or a fixed bug

Pictures load from the published guide site, so without a network connection only the pictures
are missing. Close it with **Got it** or the × in the corner. A version is shown once: with several
tabs or browsers opening at the same time, only the first one to open gets it. If you skipped several versions, all of them are shown; when there are too
many, the newest are shown and the rest are a link to the
[changelog](https://github.com/receptron/mulmoterminal/blob/main/docs/ChangeLog.md). It is in Japanese when the
app's language is Japanese, and in English otherwise. To read it again after closing it, open
**Settings → Release notes**: pick any version up to the one you are on and its page is shown there,
without changing which versions the window has already shown. The same pages are in the
[release guides](index.html).

### Where settings live

| Path | What's in it |
|---|---|
| `~/.mulmoterminal/config.json` | Global settings — directory presets, header, theme, notifications, models |
| `.mulmoterminal.json` in a project | That project only — colour, name, ordering |

Your existing `~/.claude/` setup (hooks, MCP servers, `CLAUDE.md`, permissions) is **not
touched**. What runs is your own `claude`, so all of it keeps working.

Change settings from **Settings** in the UI, or type `/mulmoterminal-config` in a session and
have it written for you. → [Configuration](config.html)

### Reaching it from another machine or your phone

The server listens on **loopback (127.0.0.1) only** by default, so a malicious page you
happen to open can't drive your local Claude. To reach it from elsewhere, an **SSH port
forward** is the recommended route.

If you only want to watch and reply from a phone, there is a dedicated path for that.
→ [From your phone](phone.html) / [Mobile notifications](notifications.html)

---

## The CLIs it drives {#cli-tools}

MulmoTerminal is a cockpit over the tools you already develop with, so what you have on your
`PATH` decides how much of it lights up. `claude`, `git` and `gh` carry the core grid; each
remaining row unlocks one feature.

**"Required" here means losing it costs whole views rather than one button** — [`init`](#init)
marks a missing one `✗`. The only thing that stops the server from starting is a missing
**default agent** — `claude` unless you declare another one
([Starting without Claude Code](agents.html#default-agent)). Without `git` and `gh` the server still
starts, but worktrees, diffs and the GitHub PR and issue features are gone (with `glab`, GitLab
projects still get theirs), so in practice you need them. A
recommended or optional row costs you that one feature.

| | Tool | What it gives you | Install |
| --- | --- | --- | --- |
| **Required** *(unless you declare another default agent)* | `claude` | every Claude session | [Step 2](#step2) |
| **Required** | `git` | [worktree isolation](features.html), each cell's branch / unsaved-dot / diff readout, the PR footer | [Step 3](#step3) |
| **Required** | `gh` | the [cross-repo PRs & Issues view](github.html) and one-click PR creation | [Step 3](#step3) |
| Optional | `glab` | the same for **gitlab.com** projects — list, start work on an issue, open a merge request | `brew install glab`, then `glab auth login` |
| Recommended | `tmux` (the latest release, 3.8 as of 2026-10-10) | [session persistence](features.html) — terminals survive a server restart | `brew install tmux` · `sudo apt install tmux` · Windows: `winget install -e --id marlocarlo.psmux` (3.4.0+) |
| Optional | `codex` | [Codex sessions](basics.html#claude-and-codex) in a cell, alongside Claude | `npm i -g @openai/codex` |
| Optional | `ffmpeg` | video rendering from the [GUI panel](features.html)'s mulmo-script plugin | `brew install ffmpeg` · `sudo apt install ffmpeg` |
| Optional | `ollama` | [claude-ollama](claude-ollama.html) — Claude Code against a fully local model | [ollama.com/download](https://ollama.com/download) |
| Linux only | a file dialog | the launcher's **Choose a folder** button and the path menu's **Insert a file path**, which open an OS dialog on the machine the server runs on. macOS and Windows have one built in, and **WSL** uses the Windows one — nothing to install. A Linux desktop needs one; without any, they say so and you type the path instead | `sudo apt install zenity` · `sudo dnf install zenity` · `kdialog`, `qarma` and `yad` also work |

[`init`](#init) reports which of these it can find on this machine.

A **Shell** cell needs none of them — pick Shell in an empty cell and give it a directory.
For a different model, see [Using another model via OpenRouter](providers.html).

---

## What to read next

1. [Basics — what you can do in the grid](basics.html) (how to read the screen)
2. [FAQ](faq.html) (existing sessions, Windows, token cost, how it compares)
3. [Scenarios — workflows by example](scenarios.html)
4. [Configuration](config.html)
5. [Glossary](glossary.html)

> 日本語版は [はじめに — 起動するまで](../ja/getting-started.html) にあります。
