---
title: Run multiple Claude Code sessions in parallel
nav_title: Basics
layout: default
parent: Essentials
grand_parent: English
nav_order: 2
description: Running several AI coding agents (Claude Code, Codex) in parallel from a browser terminal — how to read a cell, what the status colours mean, and the cockpit roster. Vibe coding with the terminal as your hub.
---

# Basics — what you can do in the grid today
{: .no_toc }

- TOC
{:toc}

---

## The grid is "a board of agents"

The grid view is the screen for **supervising many AI coding agents (Claude Code, Codex) in
parallel**. Vibe coding with one agent needs one terminal; going **parallel** is what makes this
screen necessary. Each cell is one independent
agent (or terminal). While one is thinking, you push another cell forward and pick up **only the ones that
call you** — **amber** for a cell awaiting input or a permission, a **green ring** for a turn that finished and
awaits review — the goal is to run many agents solo instead of babysitting them all.

**The grid is the app.** `http://localhost:34567/` lands here (the URL settles on `/terminals`), and
there is no second screen to switch to: focusing on one agent is **zooming its cell**, which gives
it the window and opens the **GUI panel (Canvas)** beside it — where that agent's tool calls render
as diagrams, forms, images, documents and slides rather than printed text.

![One agent zoomed, with the GUI panel beside it](../images/zoom-canvas.png)

The top toolbar is one row, split by a rule into **which view you are in** and **what you do inside
it**:

| Group | Buttons |
|---|---|
| **Switch view** (left of the rule) | **Grid** and **Collections** — the two places to be |
| Pinned collections and feeds (left of the rule, its own group) | The favourites you promoted to the toolbar — one press each, from either view. Nothing shows until you promote one (→ [A favourite you open all day](config.html#toolbar-pins)) |
| Inside Collections | **Feeds**, **Wiki**, **Files** appear once you are in the content section. **Accounting** is the first button on the Collections screen's own top row, ahead of the pinned favourites |
| Inside the grid | **New terminal**, cell ordering, the status tally, and the **More features** menu holding **Library**, **Blueprints**, **Skills**, **Processes** and **Usage** — plus **Rooms** once a room exists and **Worklog** once it is turned on. **Pull requests** gets its own button once Settings lists a repository |
| Always | sound, **Settings** (and, on the grid while a cell is enlarged, the roster / filmstrip switch) |

A full-screen surface (Collections, Wiki, PRs, Accounting, Files) **returns to the view you opened
it from** when you close it.

## Launching an agent or a shell (launcher form) {#launcher}

Empty cells in the grid show a **launcher form**. This is where you choose **what** to run and **where**.

![The launcher form in an empty cell](../images/grid-launch-form.png)

| Part | Role |
|---|---|
| **Agent Picker** (**Claude / Codex / Antigravity / Grok / Muse / Copilot / Cursor / Shell**) | Choose what runs in this cell — an **agent**, or **Shell**: your OS default shell (`$SHELL`), with nothing to install and nothing to configure. This is the control that starts a real agent session; the **launch commands** below run your own command line verbatim. What each agent needs, how it resumes, and how it reaches the GUI tools: → [Which coding agent](agents.html) |
| **WORKING DIRECTORY** | Enter the working directory (the play button launches it). Pause typing for a second and the matching subfolders are listed under the field — ↑/↓ to choose, Tab or a click to take one; for a folder that does not exist, starting asks whether to **create it**, or create it and run **`git init`**; tick the box to have the same done next time without being asked (`missingDir`, changed in Settings → Sessions and background tasks). Frequently used directories are offered as **chips**: click one to fill the field, or press its play button to launch right away. They are recorded from wherever you launch, except worktrees — one of those is a single task's branch, deleted with the task. A **WORKSPACE** chip always leads that row (→ [which directory to launch in](#launch-dir)) |
| **Model picker** (when Claude is selected) | Pick the backend / model for this session only (→ [providers](providers.html)) |
| **GUI tools for this folder** switches (with an agent selected) | Each row says what it lets the agent do and which folders want it. Register a GUI tool group (`render` / `data` / `media` / `external` / `plugins`) as an MCP server **for the directory, not for this session**. With **Claude, Codex or Copilot** picked they are **absent while the workspace is selected** — everything is available there without registering anything. With **Antigravity, Grok, Muse or Cursor** picked they stay, in the workspace too: registration is those agents' only way to get GUI tools anywhere (→ [Antigravity, Grok, Muse and Cursor register everywhere](#antigravity-gui-tools)). With **Claude or Codex** picked, **Display** (`render`) reads **always on**: those cells are handed the `render` group at every start, in any directory — all of it except `presentBrep` (a 3D model built from code the agent writes, run inside the server), so the row's switch is labelled **Also allow 3D solids (presentBrep)**. With any other agent the Display switch turns presentBrep on too, and the row says so |
| **OR ISOLATE IN A WORKTREE** | In a git repo, enter a task name and hit **New worktree** to create an isolated worktree and launch there. Existing worktrees are listed below it |
| **OR RESUME HERE** | Conversations that already exist in this directory, **for the agent the Agent Picker has selected** — click one to continue it. The heading names the agent when it is not Claude (`or resume a codex conversation here`) |
| **OR RUN A SCRIPT** | Run one of the directory's scripts from `script.json` in this cell (→ [Scenarios](scenarios.html#scripts)) |
| **OR LAUNCH** | Start a configured **launch command** (`codex`, `htop`, anything) as a persistent terminal |

**A worktree holds one session.** It is tied to a branch, so it is never started twice: a row with
nothing on it starts the first session, `resume` continues the one it already has, and `in use`
cannot be clicked because that session is open in another terminal.
→ [Isolating work in a git worktree](worktree.html#one-session)

**OR RESUME HERE** works the same way: a session marked `● open` is being viewed somewhere and is
refused, because opening it here would detach whoever has it. "Somewhere" includes another browser
tab and a second `mulmoterminal` running on this machine.

**`● running` means it is still alive with nobody attached** — what a server restart leaves behind,
since sessions survive it. The row can be resumed as usual, and the **stop** button beside it ends
that session without touching the conversation: the transcript stays, so the same row can be
resumed later. What is lost is whatever the agent was doing at that moment, which is why it asks
first. Rows marked `● open` have no stop button — close those from the terminal that has them.

**The list belongs to the picked agent.** Each agent keeps its history in its own place — Claude in
`~/.claude/projects`, Codex in `~/.codex/sessions`, Grok in `~/.grok/sessions`, Antigravity in its
own brain directory, Muse and Copilot each in a SQLite index of their own, Cursor under
`~/.cursor/projects` — and only that agent can continue what it wrote. So switching the Agent Picker
replaces the list, and a conversation is always resumed by the agent that started it. Two limits
worth knowing: **Shell shows no list** (a shell has nothing to resume), and the **Antigravity** list
can only show conversations *MulmoTerminal* started — agy records nothing that maps a conversation
to a directory, so the directory comes from MulmoTerminal's own log and a conversation started in
the Antigravity IDE will not appear here.

**Change the directory and these lists empty at once.** Everything under **WORKING DIRECTORY** —
**OR RESUME HERE**, the worktree rows, **OR RUN A SCRIPT** — was read for the directory that was in
the field at the time, so the moment you type or pick a different one they are replaced by a single
`Loading this directory's sessions, worktrees and scripts…` row until the new ones arrive, so you
never click a row that belongs to the previous directory.

**Shell** takes the same working directory and the same play button as an agent. A shell has no
model, no MCP registration and no worktree, so those rows disappear while it is picked — and the
cell it opens is a persistent terminal (running / exited), not an agent session.

![The same form with Shell picked — only the working directory is left](../images/grid-launch-form-shell.png)

### Which directory to launch in — the workspace or a project {#launch-dir}

**What you put in WORKING DIRECTORY decides which GUI tools that cell gets.**
The reference point is the **workspace** — the server's default working directory (`CLAUDE_CWD`).
It is settled in this order: `--cwd`, then the `CLAUDE_CWD` environment variable, then the directory you ran `npx mulmoterminal` in.
When you lose track of which one it is, the `Workspace: …` line printed at startup is the answer.
Collections, Wiki and Accounting read and write there whichever cell you are in (only the Files pane follows the directory of the cell it belongs to).

**The directory decides WHICH tools a cell gets; the agent decides whether the workspace rule
applies to it at all.** How an agent can be handed tools is a property of its CLI, not a setting —
the full account is [How each one reaches the GUI tools](agents.html#gui-tools).

| The agent | How it can be handed tools | In the workspace | In a project directory |
|---|---|---|---|
| **Claude / Codex / Copilot** | a flag on the session itself | **Every GUI tool, with nothing to register** | **Only the groups registered for that directory** — register one with the MCP toggles |
| **Antigravity / Grok / Cursor** | a config file in the working directory | only what **that directory** registered — the workspace is no exception | only what that directory registered |
| **Muse** | one plugin installed per machine, narrowed back per session | only what **that directory** switched on | only what that directory switched on |

**A Claude session reads its own MCP config in either directory** (`.mcp.json`, `claude mcp add`, your claude.ai connectors).
Your [MCP servers](config.html#settings-modal) (`userMcpServers`) are merged into **a Claude or Copilot session that carries every GUI tool** — which in the grid means one launched in the workspace, and only that. A cell in a project directory does not get them, and neither does Codex (what Codex is handed is MulmoTerminal's own GUI tools; its own MCP config is a `~/.codex` matter).

**To have every GUI tool without registering anything, launch Claude, Codex or Copilot in the workspace.**
A cell started there can draw into the Canvas and work with collections with no toggle to turn on.
Antigravity, Grok, Muse and Cursor gain nothing from the workspace: they take what the directory registered wherever they run.
**A launch command is not one of these**, even when the command you typed is `claude`: a launch command runs verbatim, so it is a terminal with that program in it and carries no GUI tools. The Agent Picker is what starts an agent session.

{: .note }
> **If you also run MulmoClaude, make the workspace the directory MulmoClaude uses** (`~/mulmoclaude` by default).
> **It is not the directory you cloned MulmoClaude into** — it is the shared place both apps keep their data.
> To make it the default, run `npx mulmoterminal` from there or pass `--cwd ~/mulmoclaude` — it is settled when the server starts, so changing it means restarting it.
> The preset skills and help docs are seeded only when the default working directory is that workspace.
> → [Environment variables](config.html#env) (`CLAUDE_CWD` / `MULMOCLAUDE_WORKSPACE_PATH`)

**The workspace is one chip away.**
A **WORKSPACE** chip always sits at the head of the launcher's chip row, apart from the recent directories and named for its role rather than its folder, with an icon of its own.
Its play button launches there; the chip itself only fills WORKING DIRECTORY.
While the workspace is selected **with Claude, Codex or Copilot picked**, the MCP toggles are gone, replaced by `GUI TOOLS — All of them, automatically`, because there is nothing left to register. Pick **Antigravity**, **Grok**, **Muse** or **Cursor** and the toggles come back, workspace or not — see below.

![The launcher's chip row — the workspace leads it](../images/v4.3.1-workspace-chip.png)

**In a project directory, register what you need with the MCP toggles.**
**Display** (`render`) and **Image, video and audio generation** (`media`) draw in the Canvas panel beside an enlarged cell, **Workspace data** (`data`) is collections and the books, **External services** (`external`) is Google, X, public statistics and the like, and **Installed plugins** (`plugins`) is the tools of [plugins installed into the workspace](installed-plugins.html) — MulmoTerminal never pre-approves them, but most agents are started in a mode that runs tools without asking ([who asks](installed-plugins.html#approval)).
A toggle registers **the directory, not the session**, so it takes effect on the next session started there — it never reaches a session already running.

### Antigravity, Grok, Muse and Cursor register everywhere — the workspace included {#antigravity-gui-tools}

**These four have no such rule.** Even in the workspace, their GUI tools are whatever
**that directory** has registered — so an `agy`, `grok`, `muse` or `cursor` session in the workspace
with nothing registered has **no GUI tools at all**, while the same session in a project you once flipped
Canvas on for has them. That is the shape of the surprise: `presentDocument` works in your project
and is missing in the workspace, which is the one place everything is supposed to work.

The reason is how these CLIs take their tools, not an oversight. Claude, Codex and Copilot can be
handed tools **for one session** when it starts, so the workspace simply hands them everything. The
other four cannot. Antigravity, Grok and Cursor read their tools from a **file in the working
directory** (`.agents/mcp_config.json`, `.grok/config.toml`, `.cursor/mcp.json`), which MulmoTerminal
writes from that directory's toggles and leaves the rest of the file as you wrote it. Muse reads them
from a **plugin installed once per machine**, which MulmoTerminal narrows per session to what the
directory switched on. Either way the tools belong to the directory, so being in the workspace
changes nothing.

**Cursor also needs each server approved**, or it silently skips it and the cell reports no MCP
servers. MulmoTerminal approves the entries it wrote each time a cursor cell starts, so there is
nothing for you to do; servers you added to that file yourself are left as you wrote them.

**To give an Antigravity, Grok, Muse or Cursor session GUI tools — in the workspace or anywhere else:**

1. In an empty cell's launcher, pick **Antigravity**, **Grok**, **Muse** or **Cursor** in the Agent Picker.
2. Put the directory in **WORKING DIRECTORY** (the **WORKSPACE** chip, if that is where you want it).
3. The **GUI tools for this folder** switches stay visible — they do not disappear
   for these the way they do for Claude, Codex and Copilot. Flip on what you need: **Display**
   (`render`) is the one that carries `presentDocument`, `presentChart`, `presentSpreadsheet`,
   `presentHtml` and `presentForm`.
4. **Launch a new session.** A toggle registers the *directory*, so it never reaches a session that
   is already running — the one you have open keeps whatever it was given when it started.

You can check it from the outside: `<that directory>/.agents/mcp_config.json` (Antigravity),
`<that directory>/.grok/config.toml` (Grok) or `<that directory>/.cursor/mcp.json` (Cursor) should now
list a `mulmoterminal-render` server; for Muse the registration is machine-wide and shows in
`muse plugins list` instead. In a cursor cell, `cursor-agent mcp list` says `ready` once the entry is
also approved — which the cell does for you as it starts. In the session, the tool is
called `mcp__mulmoterminal-render__presentDocument` — or
`mcp__plugin_mulmoterminal_render__presentDocument` in a Muse cell.

**If MulmoTerminal cannot read Claude Code's settings** for the folder (`~/.claude.json` or a
`.mcp.json` in it or above it is half-written, unreadable, or a broken link), it does not guess and
changes none of these files: an Antigravity or Grok session starts with what its file already lists, a
Cursor or Muse session starts without GUI tools, and the launcher shows no **GUI tools for this
folder** switches. Fix that file and start the session again.

## Reading a cell — "what each agent is doing and where"

The header of a running cell has two rows. Together they capture that agent's **status, location, and current work**.

![A running cell (two-row header)](../images/grid-one-cell.png)

- **Row 1 (what to compare):** status dot, project badge, git chip (`⎇ branch ●changes`), **model /
  context size**, what that agent is **doing right now**, a note you can write, and reorder /
  **History** / **Tools** / set aside / expand / close. **History** is a menu of the prompts you
  sent, the whole conversation, and the **Activity timeline** (what the agent ran — Claude); **Tools**
  lists the tools the agent used, the **Canvas** and this folder's **Collections**, and below them
  **Restart the agent** (same conversation, new process). A pane opens beside the enlarged cell, or —
  picked from a tile — to the right of the tiled grid, where it stays on that cell until another
  cell's menu opens one.
- **Row 2 (what to read and do):** the **directory path** — click it for a menu with *Insert a file
  path* (pick a file in the OS dialog and type its path at the prompt), *Reveal in the file manager*,
  *Browse files in the app* (the file tree beside this terminal — to the right of the grid if the
  cell is tiled), *This directory's settings*, *New terminal here*, and the repository's pages under a heading naming where it lives —
  **GitHub** (*Repository / Issues / Pull requests / Actions*) or **GitLab** (*Repository / Issues /
  Merge requests / Pipelines*) — then **Run**, **Skills** and your own buttons
  ([configured in config](config.html#header)). The
  connection state appears here only while it is connecting or has failed.

A **Run** command cell or a **launcher** cell (a shell, or a command of your own) has the same menu
on the path in its one header row — without *Insert a file path* for a Run command, whose output
has no prompt to type into. The repository section appears only when the directory's remote is on
GitHub or GitLab.

**Looking for one file?** The file tree's header has a **search** button: type part of a name and
pick from the list, and it opens with the tree expanded down to it. In a **git repository** the
candidates come from git, so anything your `.gitignore` excludes is not offered; a directory that
is **not** a repository is walked instead — no ignore file is read, and only a short list of
directories nobody authors by hand (`node_modules`, virtualenvs, caches) is skipped; the panel
says so. A
[`files-find` shortcut](config.html#keymap) opens the same panel — and opens the pane first if it
is closed — but nothing is bound by default.

**Looking for one line, not one file?** The button beside it searches **inside** the files. Matches
are grouped by file with the matching lines under them, and picking one opens the file *and* puts
the cursor on that line. The query is taken literally unless you turn on the regular-expression
toggle, and case is smart: a lower-case query matches either case, one with a capital in it does
not — the `Aa` toggle forces the strict reading. The same `.gitignore` rule as above applies, and a
file your agent created a moment ago is searched too. **A file you have open with unsaved edits is
searched from what is on your screen**, not from what is on disk — it is marked `unsaved`, and its
line numbers are the ones you can see rather than the ones in the saved file. That last part applies
to the default literal search; **turn on the regex toggle and that one file is left out entirely**,
with a note asking you to save it, because running a half-typed pattern on the page can freeze it.
Its out-of-date matches from disk are dropped either way, so nothing ever sends you to a line that
has moved.

**What you typed is picked out in every line**, and a long line is scrolled so the match is in view.
**The result you are on opens onto the lines around it**, so you can tell whether it is the one you
want without leaving the panel. The total number of matches is shown above the list. The
[`files-search` shortcut](config.html#keymap) opens it, and is likewise unbound by default.

**Right-click a row in the file tree** to put that file's path at the terminal's cursor —
*Insert relative path* or *Insert absolute path*, and `Shift+F10` on the row does the same from the
keyboard (arrows move between the items). Directories work too. The relative one appears only while
the tree and the terminal are in the same directory, since that is when it means the same thing at
both ends.

> **Status shows up as color.** A bluish border means **working** (thinking), **amber means awaiting input or a
> permission** (Needs input), a **green ring + glow means a finished, unreviewed turn** (Done — review; the
> thumbnails and roster rows use that same green), and neutral means idle. A sound plays too, so you know you've been **called without watching
> the screen**. This is the heart of the grid.
>
> **Work left running in the background counts as working.** When Claude Code ends its turn but leaves a
> background command (`run_in_background`) or a background agent running, the cell keeps the working colour with a
> low flame in place of its dot, whose tooltip says that only background work is left (or the red one, when that work is heavy), and the roster badge says
> **background**. The finished colour and the sound wait until the last of that work has reported back.
> **A server is not waited for.** A background command that listens on a TCP port, such as a dev server, never reports
> back, so with only servers left the cell turns to finished once they are up, unless one takes several minutes to start. Where a server cannot be told apart, as on
> Windows, a cell with only background commands left turns to finished about a minute after the turn, server or not.
> A comment watch on a claude.ai artifact is not such work: a cell with only that left reads finished.

## Tiling many, pages, and reordering

- Add cells from the **launch panel**: the toolbar's **＋** opens it on the workspace, and the **＋**
  on a terminal's second header row, beside the code-block copy button, opens it on that terminal's
  directory (so does the `terminal-new-here` [shortcut](config.html#keymap)).
  The cell appears when you start something. With another screen in front, such as Collections, the grid
  comes back to the front with it; if you have entered something there, such as a half-written record,
  that screen stays, and a note says the terminal opened behind it. For a plain shell in a terminal's
  directory, use *New terminal here* in its path menu.
  Up to **9 cells** per page; overflow moves to the next page (tab).
- The ordering button next to **+** chooses how cells are ordered: **Attention first** (cells that need you come first), **Manual** (the way you arrange them) or **Project priority** (by a rank you give each project). → [Cell order](ordering.html)

![Agents running in parallel](../images/grid-2x2.png)

## Zooming into one (the cockpit roster)

Hit a cell's **Expand** (expand) to show that agent large — and next to it, the **cockpit roster**: a text list
with one row per session (the default). Each row carries the directory, a **summary** of what the session is
about, the last prompt,
the latest reply, a status word (running / planning / done / idle …), and the branch's **PR phase** badge
(draft / CI fail / changes / ready / merged …). **Click a row to swap** which terminal is enlarged. The ⋮ menu
on each row — or a right-click anywhere on the row — acts on that session without enlarging it: **Mark unread**
puts the green *done* colour back on an idle row so you can come back to it later (the colour only, no sound;
opening the terminal clears it as usual), **Mark read** clears a row that is waiting, **Set aside** and **Close**
do what the cell's own header buttons do (Close ends the session at once and keeps any worktree), and in
**manual** sort it also moves the row one step. In **manual** sort you can also **drag a row by its header** and drop it
anywhere in the list; the roster re-orders itself as you drag, so what you see while dragging is where the
rows will be. (**Attention first** and **Project priority** recompute the order themselves, so rows cannot be dragged there.) You stay zoomed in while still reading, in plain text, what
everyone else is doing and how far along it is — this is the main screen for running many agents.

> **Where the summary comes from.** Every agent has one. For **Claude** it is the title Claude Code
> writes for itself. For the others it is what that agent's own store calls the session — the same
> label its history list shows. For **codex**, **cursor**, **Antigravity** and **grok** that is the
> prompt the session was opened with; for **copilot** and **muse** it is the agent's own summary or
> title, which those two rewrite as the conversation goes.

![The cockpit roster — a summary list of every session on the left, one agent enlarged on the right](../images/cockpit-roster.png)

**How hard a session is working.** While a session works, its row shows a small burner instead of the status
dot. A low blue flame means only background work is left, a blue flame means the agent is working, and a red
flame means a lot is going on: five or more agents were given a prompt or used a tool in the last minute, or the session has
used a lot of CPU for a while. With more than one agent, their number is beside the flame. Hover it to read the
same in words. Subagents are counted for Claude Code. An agent that stays silent for more than a minute, thinking
or waiting for one long command, is left out until its next prompt or tool. The same burner is in the header of the
session's cell, in the grid and enlarged, in its thumbnail, and in the folded roster, where the number is in
the tip only. A shell or a launcher keeps its dot while it is merely open and shows the red flame when it has used a lot of
CPU for a while. A command cell always keeps its dot. The flame of a session you set aside does not move.

**One burner per project.** With sessions of two or more projects open, a stove above the rows shows one burner per project,
outlined in amber while one of its sessions waits for you. Click it to go there. See
[One burner per project](config.html#cockpit-stove).

**Gone quiet.** An hourglass beside a running session, in its row and in its cell's header, means MulmoTerminal has had no report from it for
10 minutes or more: no tool use, no start or end of a turn. It may be stuck, or it may be waiting for something long, such as a build. It
goes away with the next report. Restarting MulmoTerminal starts the count again.

**Folding the roster.** When the terminal needs the width, choose **Collapse the roster** at the top of any
row's ⋮ menu. The roster becomes a narrow rail with one status dot (or burner) per session, in the same order and with the
same rings: amber for waiting on you, green for finished. Hover a dot for the session's name, click it to
enlarge that session, and right-click it for that row's menu. **Expand the roster** is at the top of that menu,
and of the one ⋮ at the top of the rail. The fold is remembered by this browser, like the roster's width.

The **Show list roster / Show thumbnail strip** button in the top-right corner switches between the roster and the **filmstrip** (a thumbnail
strip; click a thumbnail's header margin to switch cells). A thumbnail's header shows its directory, a **⋮** menu — the roster row's: mark
unread / read, move left / right, set aside, close — and a close button. **Restore** returns to the grid.

![Zoom (filmstrip view)](../images/grid-zoom.png)

### Switching the enlarged terminal from the keyboard {#keyboard-zoom-switch}

You can bind keys that move the enlargement to the next / previous terminal — the keyboard equivalent of
clicking a roster row, so you can walk the whole board without reaching for the mouse. The order followed is
the one on screen, so it respects the roster's current sort (including attention-first ordering).

{: .important }
> **Nothing is bound out of the box.** Any key this claims is a key the program inside the terminal stops
> receiving, so that trade is yours to make: add a `keymap` to `~/.mulmoterminal/config.json` and the
> shortcuts turn on. With no `keymap`, they stay off entirely.

```json
{
  "keymap": {
    "zoom-next": "PageDown",
    "zoom-prev": "PageUp"
  }
}
```

→ **Binding syntax, the full action list, and which combinations can never be bound:
[Configuration → Keyboard shortcuts](config.html#keymap).**

Two behaviours worth knowing:

- **They only work while zoomed.** In the normal grid nothing happens: `zoom-next` / `zoom-prev` move the
  *enlargement*, and there is none to move. To walk the cells in the **tiled grid**, bind `focus-next` /
  `focus-prev` instead — those move the **cursor** (the focused cell lifts, and the page follows at the
  edge), and they are the mirror: they do nothing while a terminal IS enlarged. Give the two pairs
  **different keys**: one keystroke resolves to one action, so binding both to it loses one — and
  starting the server says which.
- **They stop at both ends** rather than wrapping. With only two terminals this means roughly half of your
  presses do nothing: previous-on-the-first and next-on-the-last are deliberately no-ops.

Collapsing with **Restore** returns you to the page holding the terminal you were just looking at, not the page you
originally zoomed in from.

{: .warning }
> **A bound key is taken away from the program inside the terminal.** Bind `PageDown` and, while zoomed, it
> no longer reaches `less`, `vim`, or Claude Code's own paging. Modifiers are matched exactly, so binding the
> bare key leaves **`Shift`+`Page Up` / `Shift`+`Page Down`** alone — they still scroll the terminal's
> scrollback, which is the usual way out. An active IME conversion always passes through, so a candidate list
> paging with Page Down keeps working.

On a Mac laptop keyboard there are no dedicated Page Up / Page Down keys; use **`Fn`+`↑`** and **`Fn`+`↓`**.

## Mixing agents in one grid {#claude-and-codex}

In the same grid, you can launch **Claude**, **Codex**, **Antigravity** (`agy`), **Grok**, **Muse**,
**Copilot** or **Cursor** per cell — or **Shell**, when
you only want a terminal. The agents share the same terminal experience, persistence, GUI panel, and visibility
machinery. Use each for its strengths, or throw the same task at several and compare. What each one
needs installed, how it resumes, how to point it at another binary or model, and which of them can
tell you it has finished: → [Which coding agent](agents.html). For the agents whose GUI tools are
registered per directory, see [above](#antigravity-gui-tools).

`ANTIGRAVITY_HOME` and `GROK_HOME` change where Antigravity and Grok keep their conversations.

---

Next: [Scenarios — usage by scenario](scenarios.html)
