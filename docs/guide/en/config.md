---
title: Configuration — colours, sounds, launchers, per-project settings
nav_title: Configuration
layout: default
parent: Settings
grand_parent: English
nav_order: 1
description: Configuring MulmoTerminal — the settings modal, per-project colours and names, Enter behaviour, notification sounds, fonts, keyboard shortcuts and environment variables, findable by symptom.
---

## Find it by what you want to do

| What you want / what's wrong | Where to look |
|---|---|
| A setting you wrote **does nothing** | [When a setting isn't working](#dir-settings-preview) |
| Too many cells — **which one is which project?** | [Colors and name badges](#per-dir) |
| **Shift+Enter submits instead of adding a line** | [Enter — submit vs. newline](#terminal-submit) |
| Notifications are **too noisy** | [Notification sounds](#sounds) |
| **CJK text looks wrong** / the type is too small | [Font](#font-family) · [Font size](#font-size) |
| Copy **without pressing a key** after selecting | [Copy just by selecting](#copy-on-select) |
| Move the enlargement **from the keyboard** | [Keyboard shortcuts](#keymap) |
| Roster rows are **too long or too short** | [Roster rows](#cockpit-lines) |
| A collection you open **all day** takes two presses | [Favourites on the toolbar](#toolbar-pins) |
| Let a session **see another folder** | [Several folders](#add-dirs) |
| Two `yarn dev` **fighting over port 3000** | [A port per worktree](#worktree-env) |
| A **worktree** looks like a different project | [Worktrees inherit this file](#worktree-inherit) |
| **No Canvas** when you enlarge a cell / no GUI tools | [Which directory to launch in](basics.html#launch-dir) |
| **Antigravity, Grok, Muse or Cursor** has no GUI tools, even in the workspace | [Antigravity, Grok, Muse and Cursor register everywhere](basics.html#antigravity-gui-tools) |
| Run on **a model other than Claude** | [Providers](#providers) |
| Start Claude Code through **your own command** (`ollama launch claude …`) | [Custom agents](#custom-agents) |
| Run some cells on **another subscription** (a second Claude Code / Codex login) | [Accounts](#accounts) |
| Add **your own button** to the header | [Customizing the header](#header) |
| Recolour the whole app **your way** | [Make your own colour scheme](#custom-themes) |
| Tell an issue **you have started on it** | [issueWorkComments](#issue-work-comments) |
| Stop agents **re-asking what you already decided** | [What this project already decided](#decision-digest) |
| Open it from **another machine's browser** | [`MULMOTERMINAL_HOST`](#bind-host) |

---

# Configuration
{: .no_toc }

- TOC
{:toc}

Settings live in three places: the **settings modal (Settings)**, the **global config `~/.mulmoterminal/config.json`**, and the **per-project `<project>/.mulmoterminal.json`**. Header buttons are merged from both files by `id`; a project's `chips` list replaces the global one.

{: .highlight }
> **You don't have to hand-write any of this.** Run **`/mulmoterminal-config`** in any MulmoTerminal
> session: it asks what you want to change, hands off to the skill that owns it, and also answers
> "how is this set up right now?" — including any key the app **dropped in validation**, which is
> what a setting that silently never applied looks like from the outside.
>
> Go straight to one if you already know the area:
>
> | Skill | Covers |
> |---|---|
> | **`/mulmoterminal-dirs`** | A project's colours, its position in the grid and launcher, name badge, terminal font size. Starts from the directories you actually open, reads what you already have, and follows the same pattern for the ones that have none. (Settings → **Configure appearance…** starts this one.) |
> | **`/mulmoterminal-theme`** | Your own [colour scheme](#custom-themes), appearing in Settings' picker. (Settings → **Create a theme…**) |
> | **`/mulmoterminal-header`** | [Header buttons and chips](#header), global or per project, and the cell's own [send button](#cell-send-button) (`cellSendButton`) |
> | **`/mulmoterminal-keys`** | [`keymap`](#keymap), [`copyOnSelect`](#copy-on-select), [`fileLinkOpensPane`](#file-link-opens-pane), [`conversationPaneCoversTerminal`](#conversation-pane-covers-terminal), [`terminalSubmit`](#terminal-submit) — the fix for "Shift+Enter submits instead of adding a line" — and [`questionPaneEnabled`](#question-pane). (Settings → **Set up shortcuts…**) |
> | **`/mulmoterminal-model`** | [`providers`](#providers), a per-project model, [`customAgents`](#custom-agents) and [`accounts`](#accounts) |
> | **`/mulmoterminal-notify`** | [Which moments beep or push](#sounds), and what each plays. (Settings → **Configure notifications…**) |
>
> This is how you reach the settings that have **no UI at all**. Hand-editing works too — this page
> documents every field — but the skills validate as they write, which matters for `keymap`, where a
> malformed binding stops the server from starting.
>
> You don't have to remember the names either: each Settings section that one of these skills can
> write has a button that starts that skill in a new session.

---

## Settings modal (Settings) — what you can change where {#settings-modal}

Open it from **Settings** (the gear) in the toolbar.

Under the title, a **Version** row says **which build you are running** — `X.Y.Z` on an npm
install, and on a git checkout a second `commit a1b2c3d` chip beside it, since there the version
is only whatever was last released and the commit is what identifies the build. When something
newer exists, the update notice from the header badge follows on the next line, command included.
That row is what to quote in a bug report.

Below it, **Reload config file** reads `~/.mulmoterminal/config.json` again — after you edited it by
hand, or an agent did with its own tools — and reloads the page to show it, **without restarting**
MulmoTerminal. If the browser asks before leaving a running terminal and you stay, the page takes the
new settings without being reloaded. If the file does not parse, or its `keymap` has an entry that would stop MulmoTerminal
from starting, nothing is reloaded: the running settings stay, and the button says why. A provider
key lives in the environment, so that one still needs a restart.

![The Settings modal — the sidebar scrolled to show Appearance down to Sessions, with Theme open and its Create a theme… button](../images/config-settings-modal.png)

The **sidebar** groups the sections and shows one at a time; on a phone it becomes a picker above the
section. **Voice input** appears only on a machine that can transcribe. While the settings have not been
read yet, for example because the server is restarting, a section that saves to `config.json` says so
instead, with a **Read again** button.

A button that hands a section over to a skill — "Create a theme…", "Configure notifications…" —
**asks first**. It starts an agent session in a new grid cell, so the dialog says what will happen
and how to stop it (close that cell); **Cancel** leaves you where you were, with Settings still open.

![The confirmation a skill button raises — what starts, how to stop it, Cancel / Start](../images/skill-launch-confirm-en.png)

Settings is available in **English, Japanese, Simplified Chinese, Traditional Chinese and Korean**.
It follows your browser's language unless you pick one in **Language** — the first entry in the
sidebar, because it is the one setting someone who cannot read the rest of the screen has to find
first. Settings, the status words on the grid and the roster, and every button's hover tip and
screen-reader label are translated. Other parts of the app may still be in English; the line under
the picker says so.

When a global setting changed here cannot be saved, a line at the bottom of Settings says why and
what to do (a checkbox, or a list you add to and remove from, also goes back to what is in force, while a text field keeps what you typed for another try), for example that `config.json` could not be read and was not
overwritten.

- **Appearance** — Language, Theme, Terminal font, Terminal font size, Terminal scroll speed, Waiting rows, Grid header read-outs, Toolbar pins
- **Projects** — Directory appearance, Directory settings
- **Header & launch** — Launch commands, Header buttons and chips
- **Input** — Terminal keys, Keyboard shortcuts, Voice input
- **Models & servers** — Models and backends, MCP servers
- **Notifications** — Notification sounds, Web Push notifications, Phone quick commands
- **Integrations** — GitHub and GitLab, Pull request repos, Google account, Data sources, Bot jobs
- **Sessions** — Sessions and background tasks, Sessions that survived a restart, Cost (estimated), Quit MulmoTerminal
- **Help** — Help & user guide, Release notes

![The Settings modal in Japanese — the sidebar's groups and the Notification sounds pane](../images/settings-japanese.png)

| Item | Description |
|---|---|
| **Language** | What language Settings itself is written in — your browser's (the default), English, 日本語, 简体中文, 繁體中文 or 한국어. Per browser, like the theme, and not written to any config file. With "My browser's language", a language not in this list falls back to the closest one, and the line under the picker names the language your browser asked for. **Every entry carries its English name beside it** — `한국어 (Korean)` — and so does this row in the sidebar, so a language you cannot read is one you can still get out of |
| **Theme** | Midnight / Nord / Daylight / Solarized Light / Okamoto Taro / Pink, plus [any you defined yourself](#custom-themes). Picks from what exists; "Create a theme…" starts the `mulmoterminal-theme` skill to write a new one |
| **Terminal font** | The font-family stack every terminal renders in (`fontFamily`) — **global**, unlike the size, because which fonts exist is a property of the machine. Empty means the built-in stack (→ [Terminal font](#font-family)) |
| **Terminal font size** | The xterm font size in px (8–32). Applies to every terminal **in this browser** — a phone and a desktop each keep their own. A directory can override it with `fontSize` ([below](#per-dir)) |
| **Terminal scroll speed** | How far one wheel notch or trackpad swipe moves the terminal (1× is xterm's own). Per browser, like the font size, because it is a property of the pointing device |
| **Waiting rows** | In the roster beside an enlarged cell, a row whose agent is **waiting on you** carries an amber ring and blinks; one that has merely **finished** is green and still. The checkbox turns off the movement, not the colour — and no row blinks when your system asks for reduced motion. **Compact rows** shrinks each row to its header and the session name, and the three steppers below it set how many lines each row shows before clamping (`cockpitLines` → [Roster rows](#cockpit-lines)) |
| **Grid header read-outs** | The **usage gauge** itself (on by default, `usageGauge`) and how many minutes Claude's reading may age before it is measured again (default 10, `usageProbeIntervalMinutes`); beside it, the machine's **load average** (on by default, `showLoadAverage`), and a **search box** in the middle of the top bar, on every screen, that opens the command palette (off by default, `paletteSearchBox`) |
| **Toolbar pins** | Which of your pinned collections and feeds get a button in the toolbar itself, up to five. A tick per pinned entry; none ticked leaves the toolbar as it was (`toolbarPins` → [Favourites on the toolbar](#toolbar-pins)) |
| **Directory appearance** | "Configure appearance…" — set a directory's name badge, colors, terminal palette, and grid position interactively, through the `mulmoterminal-dirs` skill |
| **Directory settings** | What each directory's `.mulmoterminal.json` is **actually doing**. Expand a row for the values in force (colors with a swatch), **which file each came from**, **keys dropped in validation**, and **keys this app never reads**. **Change here** below it edits the name, colours, status colours, theme, palette, font, grid priority, model, closing summary, extra directories, icon, background, sounds and header buttons / chips / commands (→ [Per-project settings](#per-dir)). "Explain my settings…" starts the `mulmoterminal-config` skill to say why and fix it (→ [When a setting isn't working](#dir-settings-preview)) |
| **Launch commands** | Commands you can launch besides the agents in a grid cell (`{ label, command }`). A plain shell needs no entry — the launcher's **Shell** toggle opens `$SHELL` unconfigured |
| **Header buttons and chips** | Your global header buttons and chips, edited right here — add, edit, remove, and group buttons into folders — plus the colour per status, the status colour on the header, and the [send button on each terminal](#cell-send-button) (`cellSendButton`, on). "Set up header buttons…" starts the `mulmoterminal-header` skill (→ [Customizing the header](#header)) |
| **Terminal keys** | [Copy on select](#copy-on-select) (`copyOnSelect`, off), [Clicked paths open the pane](#file-link-opens-pane) (`fileLinkOpensPane`, on), [Conversation pane covers the terminal](#conversation-pane-covers-terminal) (`conversationPaneCoversTerminal`, off), the [question pane](#question-pane) (`questionPaneEnabled`), and which bytes your Claude reads as **submit** ([Enter — submit vs. newline](#terminal-submit), `terminalSubmit`), and the [tmux prefix key](#tmux-prefix) (`tmuxPrefix`, off) |
| **Keyboard shortcuts** | Every action and the `send` row, bound or not, read-only. **Everything starts as Not set** — **Recommended keys** adds a starter set for this platform in one click (only to unbound actions and unused keys), and "Set up shortcuts…" starts the `mulmoterminal-keys` skill to bind anything else in `keymap` (→ [Keyboard shortcuts](#keymap)) |
| **Voice input** | The language you **dictate in** (your browser's, per-clip detection, or a fixed one). Shown only on a machine that can transcribe |
| **Models and backends** | The **Default agent** a new cell starts as, the backends a session can run on and whether each is **ready** now, your own ways of starting Claude Code ([custom agents](#custom-agents)) and [second subscriptions](#accounts). Each list can be added to and removed from here. "Add a backend…" starts the `mulmoterminal-model` skill (→ [Using another model](providers.html)) |
| **MCP servers** | Your own HTTP MCP servers (`userMcpServers`), merged into the **Claude and Copilot** sessions that have every GUI tool — a cell whose working directory is the **workspace**, and a session the server starts on its own (the phone, a scheduled task) unless it is started in a grid cell's shape, as an issue's seed session is. A cell in a project directory does not get this merge, and neither does Codex (the Claude MCP config **you** wrote — `.mcp.json` and the rest — is read in either directory → [which directory to launch in](basics.html#launch-dir)) |
| **Notification sounds** | Which moments beep and what each plays — one row per kind, with a preset picker and a play button. "Configure notifications…" starts the `mulmoterminal-notify` skill for a per-project sound and which moments push (→ [Notification sounds](#sounds)) |
| **Web Push notifications** | The **Notify my devices** switch (off by default → [Mobile notifications](notifications.html)) |
| **Phone quick commands** | Phrases offered as chips on the **phone's** terminal view. Tapping one fills the input box; it is sent when you press send (`quickCommands`) |
| **GitHub and GitLab** | What this app writes to a forge as you: whether a cell [says it has started on an issue](#issue-work-comments) (`issueWorkComments`, off by default) and whether a created PR [ends with the clone name](#pr-workdir-footer) (`prWorkdirFooter`, on). Below them, the [self-hosted GitLab hosts](github.html#a-gitlab-of-your-own-self-hosted) to read with `glab` (`gitlabHosts` — takes effect as soon as it is saved) |
| **Pull request repos** | The repos aggregated by the cross-repo PR/Issue view (`owner/repo`) |
| **Google account** | Google sign-in for the Calendar link (not the RemoteHost Connect) |
| **Data sources** | API keys for outside data an agent will bring in for an analysis (e-Stat, `ESTAT_APP_ID`; EDINET, `EDINET_API_KEY`; gBizINFO, `GBIZINFO_API_TOKEN`; corporate numbers, `HOUJIN_BANGOU_APP_ID`; FRED, `FRED_API_KEY`; and for SEC EDGAR, which has no keys, your contact email, `SEC_EDGAR_CONTACT`, sent to the SEC with each request as its access policy asks), used by the `importData` tool to search a source and fetch a table as a CSV ([Bringing in public statistics](spreadsheet.html#public-statistics)); **Find data** starts an agent that does this with you. A key is saved in `~/.mulmoterminal/data-source-keys.json`, apart from `config.json` and readable by your account only (not on Windows), and is never shown again. When the environment variable is set it wins over the saved key. The Bank of Japan's time series need no key, so they are not listed here ([Bank of Japan time series](spreadsheet.html#boj-series)) |
| **Bot jobs** | Whether an AI agent on someone else's server may send Python to run on this machine's GPU. Off, every job is refused. Each job opens a terminal that shows the script and runs it only after you type `y` |
| **Sessions and background tasks** | What starting in a [folder that does not exist](#all-keys) does (`missingDir`, asks by default). Whether replies [end with a closing summary](#append-system-prompt) (`appendSystemPrompt`, on — a directory's own setting wins), whether to [keep a digest of decisions](#decision-digest) (`decisionDigest`, off), and the [periodic dev-work log](#all-keys) with its interval in hours (`worklogEnabled`, off — each run costs tokens), the built-in scheduled tasks (refresh collections and feeds hourly, `feedRefreshEnabled`; sync Google Calendar hourly, `calendarSyncEnabled`; refresh repository insights every six hours, `repoInsightsRefreshEnabled` — all on), and the experimental `remoteServer` switch |
| **Sessions that survived a restart** | Every terminal still running from an earlier server, **across all directories** — the one place a session in a project you no longer open, or a plain shell, can be seen and ended. Each row says where it runs, what it is (`shell or unknown` when no agent conversation is recorded under it), how long it has been idle, and whether ending it loses anything. **Stop** ends that session only; a conversation with a transcript can be resumed afterwards. A row a terminal is holding shows `● open` instead, and is closed from there. The section also carries the two numbers that end a session unasked: `sessionIdleReapDays`, the idle days after which the server ends one, and `sessionReapIntervalHours`, how often it looks again. Rows those numbers will take are marked **due to be ended**: the row will go at the next check, not after a countdown. The saved interval and the one the running server uses can differ (after a hand edit not yet reloaded, for example), so the line under the interval says which one the server is using, and says so when a saved change has not reached it yet. A change saved here applies at once, counted from the last check |
| **Cost (estimated)** | Estimated cost readouts for Session / Today / Month |
| **Quit MulmoTerminal** | Stops the MulmoTerminal server on this machine. Closing the tab does not stop it, so this is how to stop it without going back to the terminal you started it from; start it again with `npx mulmoterminal@latest` |
| **Help & user guide** | Links into this guide |
| **Release notes** | What changed in each version, as the What's new window showed it after an upgrade; pick a version to read it again, with a link to the full changelog |

## When a setting isn't working — look here first {#dir-settings-preview}
When a setting you wrote doesn't take, open **Settings → Directory settings**. Per directory, it shows
what that `.mulmoterminal.json` is **actually doing**.

- **The values in force** — colors with a swatch. What you see is what is being used.
- **Which file each came from** — the global `~/.mulmoterminal/config.json` or the project's
  `<project>/.mulmoterminal.json`.
- **`Dropped as invalid:`** — keys thrown away because the shape was wrong.
- **`Not settings this app reads (a typo?):`** — keys this app never reads. `badgeColour` for
  `badgeColor`, or a global-only setting written per-directory.

![Directory settings — the values in force with colour swatches, the file they came from, and the keys that were never read](../images/config-dir-settings.png)

*Here `badgeColour` (a misspelt `badgeColor`) and `fontSize2` are called out as keys the app never
reads. A setting you wrote that did nothing shows up in exactly this line.*

**A setting that never took effect looks exactly like one you never made, until you can see this.**
Why the misspelt key stays in the file at all: [keys this version doesn't know survive](#unknown-keys).

## Per-project settings — colors, names, ordering (`.mulmoterminal.json`) {#per-dir}

Place this at the project root to change the appearance, sound, and header of **terminals (grid cells) opened in that directory**.

Open it in the Files pane and the editor knows this file's keys: it offers them as you type (`Ctrl+Space` asks) and underlines a value the server would reject — a misspelt key or a colour it cannot read — before you save.

To get to it from Settings: **Settings → Directory settings**, expand a directory, and press **Open in Files** beside its file — or, where it has none yet, **Create .mulmoterminal.json and open it**, which writes an empty `{}` first. Either one closes Settings and opens the file in the full-screen Files view.

Or change it without opening the file:

1. Open the directory's row. From a terminal, click the directory path in its header and choose
   **This directory's settings**; or go to **Settings → Directory settings** and expand the row.
2. Under the values, **Change here** has a field for every key the file can hold, except
   `mobileFiles`, `review` and `release` (those are set in the file only). That covers the name, the colours,
   the header's status colours, the terminal theme and palette, font and size, grid priority, the
   model, the closing summary, extra directories, the icon, the background, the sounds, the header's
   buttons, chips and commands, the Skill menu, the Mulmo menu's decks, the Outputs menu's folders and the per-worktree variables.
3. Change a field. It is saved as soon as you leave it (or pick the colour), and applies at once.

More about the form:

- **Use global** removes that key from the file, so the global setting applies again.
- **This checkout only** moves a key into [`.mulmoterminal.local.json`](#local-config), and **Share**
  moves it back. A key that file already holds is saved there and marked *this checkout only*.
- Setting any status colour here replaces the whole global set of status colours for that
  directory, as `headerStatusColors` in the file does.
- The status colours and the palette are saved as a whole set, so an entry the app was already
  ignoring there (an unknown palette key, a value that is not a colour) is dropped on the next save.
- Keys the form does not show are left as they are.

### Which model to use

```json
{
  "provider": "openrouter",
  "model": "moonshotai/kimi-k2.7-code"
}
```

The backend and model this directory's sessions start on. Omit `provider` and give only `model` to
pick a different model on Anthropic itself. → [Using another model via OpenRouter](providers.html)

### Name badge and colors

```json
{
  "name": "acme-web",
  "badgeColor": "#2563eb",
  "headerColor": "#0b2545",
  "headerTextColor": "#e6f0ff",
  "cellColor": "#0e1117",
  "cellBorderColor": "#1f6f4f",
  "dotColor": "#22c55e",
  "buttonColor": "#a7f3d0"
}
```

All values are `#rrggbb`. The working / needs-you status colors take priority over these background colors (which show when idle).

Leave `headerTextColor` out and the header's text — the path, the title, the model / context and token
chips — is derived from `headerColor` so it stays readable on it.

`headerColor` and `headerTextColor` are the **idle** pair, and they apply only while that colour is
what shows. A cell that is working, done, or needs you has replaced the header background with the
theme's status tint, so its text goes back to the theme's own — an ink chosen for your header colour
is not readable on a tint the theme mixed.

To recolour those states, name them:

```json
{
  "headerColor": "#0b2545",
  "headerStatusColors": {
    "working": "#6d28d9",
    "done": { "background": "#166534" },
    "blocked": { "background": "#7c2d12", "text": "#ffe8a3" }
  }
}
```

Only `working`, `done` and `blocked` — there is no `idle`, because `headerColor` is idle. A status
you don't name keeps the theme's tint. **Omit `text` and a readable one is derived** from that
background, so naming a single colour can never come out unreadable. The global default for every
directory can also be picked in **Settings → Header buttons and chips → Header colour per status**,
with a sample of each header beside its colours.

Or keep your own colour throughout with `"headerStatusTint": "none"`, which leaves `headerColor` in
place while **working** and **done**; the status still reads from the cell border, the status dot and
the pill. It deliberately does not reach **blocked** — that is the state where nothing proceeds until
you answer, so it keeps the theme's amber unless `headerStatusColors.blocked` says otherwise. The
global default can also be switched in **Settings → Header buttons and chips → Status colour on the header**.

Both keys also work in `~/.mulmoterminal/config.json`, where they are the default for every
directory; a `.mulmoterminal.json` that names either one outranks it for that directory.

### A repository that ships `repo.json` {#repo-json}

[`repo.json`](../../repo-json.html) is an **open repository-metadata format**: one small file, at
the repository root, that any tool can read. MulmoTerminal reads it, so a project that ships one
gets a named, coloured, icon-bearing cell without knowing this app exists.

```json
{
  "name": "diffusion-lab",
  "description": "Training and evaluation for latent diffusion models",
  "icon": "docs/logo.png",
  "color": "#7c3aed"
}
```

- **`name`** → the badge.
- **`icon`** → the cell icon. A string, or an array with sizes; the best usable entry wins.
- **`color`** → **all seven** chrome colours. The header is the colour exactly; the badge, border,
  status dot, buttons and cell body are derived from its hue; the header text is derived for
  contrast and is never declared. `color.background` sets the cell body directly.
- **`extensions.mulmoterminal`** → anything this app understands that the open format doesn't —
  `theme`, `orderPriority`, `sound`, and the rest of the keys on this page.

The three files layer, general to specific:

```
repo.json  →  .mulmoterminal.json  →  .mulmoterminal.local.json
the project    this app's settings    this checkout
```

Each replaces whatever keys the one below it set. A repository can ship `repo.json` alone and never
create the other two; equally, a `.mulmoterminal.json` colour wins over `repo.json`'s, which is how
you keep your own palette for a project whose brand colour you would rather not look at all day.

### Several clones of one repository (`.mulmoterminal.local.json`) {#local-config}

Working on one repository in several checkouts at once — `acme`, `acme2`, `acme3` — they are the
same project and should differ in nothing but the colour that tells them apart in the grid. Put a
`.mulmoterminal.local.json` beside the shared file:

```jsonc
// .mulmoterminal.json — the project. Complete on its own, colours included, so somebody with a
// single clone needs nothing else. Safe to commit.
{
  "name": "acme-web",
  "theme": "nord",
  "badgeColor": "#1b3479",
  "headerColor": "#2d4ea9",
  "headerTextColor": "#ffffff",
  "orderPriority": 30
}

// .mulmoterminal.local.json — this checkout only. Add it to .gitignore.
{
  "badgeColor": "#27b4a8",
  "headerColor": "#4ed0c5",
  "orderPriority": 65
}
```

- **The local file wins, key by key.** Keys it does not name keep the shared value.
- **Whole keys, not a deep merge.** A `colors` block in the local file replaces the shared one
  entirely rather than merging into it — one key is one intent, and a palette assembled from two
  files is harder to predict than one you can read in a single place.
- **Everything is still validated.** A local file is not a way past the rules; a colour that isn't
  `#rrggbb` is dropped there exactly as it would be in the shared file.
- **A relative path means the same in both** (`icon`, `sound`, `addDirs`) — they resolve against
  the directory, not against the file.
- **Either file can stand alone.** A checkout may have only a local file, and a malformed one file
  leaves the other still working.
- **Both trigger the live reload**, so editing your own clone's colours recolours the cells at once.

Settings → [Directory settings](#dir-settings-preview) names both paths and lists which keys the
local file took over — which is the answer when you change something and the cell disagrees.

### Project icon (`icon`) {#dir-icon}

`icon` puts an **image** next to the name badge — the project's own logo, so a cell is recognisable
before you have read a word of it:

```jsonc
{
  "icon": "docs/logo.png",                  // a file in this directory
  // "icon": "https://example.com/logo.svg" // or a URL
  // "icon": "data:image/png;base64,iVBO…"  // or an inline image
}
```

It appears in the **cell header**, the **cockpit roster** and the **filmstrip thumbnails** while a
cell is enlarged, on the **launcher's directory chips**, and in the [phone's](phone.md) **terminal list and terminal
screen** — so the same picture identifies the project everywhere it is offered or running.

- **A path is relative to this directory.** An absolute path, or a `../` that escapes the
  directory, is rejected — the same confinement `sound` has, so an opened project cannot point
  MulmoTerminal at files elsewhere on your machine.
- **Formats:** PNG, JPEG, **GIF (an animated one plays)**, WebP, AVIF, SVG, ICO, BMP. A file with
  any other extension is ignored.
- **Commit it to the repository.** That is what makes a fresh clone — and a
  [worktree](#worktree-inherit) cut from it — arrive with the icon already set; the `icon` key is
  carried over as written, so the same relative path resolves in the worktree's own tree.
- An icon that stops resolving (a renamed file, a host that is down) simply doesn't appear. Check
  what the app actually resolved in Settings → [When a setting isn't working](#dir-settings-preview).
- Not to be confused with a header **button's** `icon`, which is a
  [Material Symbols](https://fonts.google.com/icons) name (or a `github:` icon) rather than a picture.

### The favicon is picked up on its own {#auto-dir-icon}

You usually do not need to write `icon` at all. A directory that sets **none** shows the icon its
repository already ships:

1. `public/favicon.svg`, then `favicon.svg`
2. `public/apple-touch-icon.png`, then `apple-touch-icon.png`
3. `public/favicon.png`, then `favicon.png`
4. `public/favicon.ico`, then `favicon.ico`
5. a web manifest (`public/site.webmanifest`, `public/manifest.json`, or either at the root) — its
   largest non-`maskable` icon

First hit wins, ordered by how the image survives being drawn at 14px rather than by how common it
is. `docs/logo.png` and `assets/logo.*` are deliberately **not** searched: a "logo" is as often a
wide README banner as an icon, and one of those at 14 square pixels is a smudge.

Two ways to turn it off, meaning different things:

- **`"icon": false`** in a project's own file — no icon on *this* project's cells. Worktrees
  inherit it.
- **`autoDirIcon: false`** in `~/.mulmoterminal/config.json`, or the checkbox in
  Settings → *Directory appearance* — off everywhere. Reach for this if the behaviour itself is
  unwanted; writing `"icon": false` into every repository is not the way.

**A key written wrong does not fall back to the favicon.** `"icon": "logo.png"` pointing at a file
that isn't there leaves the cell with no icon at all, on purpose — a broken setting has to look
broken. Settings → [When a setting isn't working](#dir-settings-preview) lists the key under the
ones that were dropped.

### Terminal background (`backgroundImage`) {#dir-background}

`backgroundImage` puts a **picture faintly behind this directory's terminals**, the way Eterm did. The
text stays readable because the picture is blended with it: on a dark theme only what is lighter
than the terminal background shows, on a light theme only what is darker.

```jsonc
{
  "backgroundImage": "art/wallpaper.jpg"             // a file in this directory, 15% opaque, fills the terminal
  // "backgroundImage": {
  //   "image": "art/wallpaper.jpg",             // or a URL, or a data:image URI, as for `icon`
  //   "opacity": 0.25,                          // above 0, at most 1
  //   "fit": "contain"                          // "cover" (default) crops to fill; "contain" shows it whole
  // }
}
```

- **The image follows [`icon`](#dir-icon)'s rules**: a path relative to this directory and
  confined to it, or an `http(s)://` URL, or a `data:image/…` URI; the same image formats.
- **Opacity is the one to tune.** Start low: a photo at 0.1–0.2 reads as a backdrop, and much
  higher starts competing with what the terminal says.
- A worktree inherits the key as written, so a committed image appears there too.
- A value that cannot be used (a missing file, an opacity out of range, an unknown `fit`) draws
  nothing, and Settings → [When a setting isn't working](#dir-settings-preview) lists the key as
  ignored.

### Sound for this directory

```jsonc
{
  "sound": "./.mulmoterminal/alert.mp3", // every kind, unless overridden below
  "sounds": { "command-failed": "preset:gong" } // one kind only
}
```

Both beat the global settings for terminals opened here, so one project can be told apart from
another by ear. A file path is **relative to this directory** — an absolute path, or a `../`
that escapes it, is rejected. `preset:<id>` works in both `sound` and `sounds`, so a project needs no
audio file of its own. → [Notification sounds](#sounds)

### The terminal itself (xterm palette) {#dir-colors}

Where `headerColor` and friends tint the **chrome** (header / cell frame), **`colors` (and `theme`) tint the terminal
itself (xterm)**. `colors` overrides xterm's ITheme — `background` / `foreground` / `cursor` and the 16 ANSI colors
(`red`, `green`, …).

```json
{
  "name": "🌌 van-gogh",
  "headerColor": "#0b1a4a",
  "headerTextColor": "#f2e29b",
  "colors": { "background": "#0a1330", "foreground": "#f2e29b", "cursor": "#f5b301" }
}
```

Set `theme` to `midnight` / `nord` / `daylight` / `solarized` / `okamoto` / `pink` for a preset palette; `colors` layers per-key
overrides on top. The color-coding screenshot in [Scenario 6](scenarios.html) combines header colors with `colors` to
paint each project — **from the header down to the terminal body**.

This block is **per project**. For the same override in *every* cell — one cursor colour across the
whole app — put it on the theme instead, in its `term` block
(→ [Setting the terminal palette outright](#theme-term)).

### Terminal font size (`fontSize`) {#font-size}

`fontSize` sets the px size of the terminal font for this directory, overriding the Settings value:

```json
{ "fontSize": 16 }
```

Valid range is **8–32**. A size outside it is clamped to the nearest end (so `99` becomes 32 rather than
being ignored); a non-number is ignored and the Settings value applies.

Use this rather than the browser's zoom (Ctrl +/−). Zoom scales the page without telling the terminal, so
xterm's character grid stops matching what the shell believes the window to be, and the cursor and line
wraps drift. Setting `fontSize` re-fits the terminal and sends the new width/height to the process, so
everything stays aligned.

### Terminal font (`fontFamily`) {#per-dir-font}

`fontFamily` pins the font stack for this directory's terminals, overriding the global
[`fontFamily`](#font-family):

```json
{ "fontFamily": "'Cica', 'MS Gothic', monospace" }
```

Same rules as the global key — see [Terminal font](#font-family) for how to choose one, what happens
to an invalid stack, and why a CJK face has to be em-square. Handy for a repo whose logs are full of
Japanese while the rest of your work is ASCII.

Unlike the global key, this one needs **no server restart**. It is not filesystem-watched either,
though: MulmoTerminal re-reads a `.mulmoterminal.json` when **Claude's own Write/Edit tools** report
having written it — which is why `/mulmoterminal-dirs` recolours the cell as you watch. Edit the
file **by hand, from outside**, and an already-open terminal keeps the old font until you reload the
browser tab.
### Where this project sits in the grid (`orderPriority`) {#order-priority}

> How the three orders work, and how to rank projects from Settings, is in [Cell order](ordering.html).
> This section is the **config key**.

`orderPriority` gives the directory a rank in the grid's **priority** ordering — the third mode on the
toolbar's ordering button, alongside auto (attention-first) and manual (the move buttons):

```json
{ "orderPriority": 10 }
```

- **Lowest first.** Any integer, including negative ones, so a project can sort ahead of everything at `0`.
- **Directories that set nothing come last**, keeping their existing order — adding the key to one project
  doesn't shuffle the rest.
- Equal ranks keep their current order, which is also what happens when several cells share one directory
  (the rank belongs to the *directory*, not the cell).

In the **grid**, only the priority mode reads it — leave the button on auto or manual and nothing changes
there, whatever your projects declare.

The **launcher's directory chips always sort by it**, whichever mode the grid's button is on, so a project
sits in the same place on both screens. The chips otherwise come in the order you last launched them, which
changes under you; declaring ranks is how you pin them down. Directories that declare none stay behind the
ranked ones, in that launch order.

### Worktrees inherit this file {#worktree-inherit}

> Creating worktrees, the rules around them and cleaning them up are in
> [Isolating work in a git worktree](worktree.html). This section is the **inheritance rule for this
> config file**.

A new [worktree](glossary.html#git-worktree) cut from the project gets its own copy of the
project's settings, so it does not show up as a grey, unnamed cell at the end of the grid. The copy
is written to **`.mulmoterminal.local.json`** ([above](#local-config)), so it layers over any shared
config the repository committed and leaves the worktree's `git status` clean:

- **The identity is copied as written** — `name`, `icon`, `theme`, `colors`, `fontSize`,
  `fontFamily`, `provider`, `model`, `headerStatusTint`, `backgroundImage`, [`review`](#dir-review), [`release`](#dir-release). Same project, same terminal, same model. `icon` is carried as
  the path you typed rather than the file it resolved to, so a logo committed to the repository is
  found again inside the worktree; one that is gitignored simply doesn't appear there.
- **The chrome colours are rotated a little around the colour wheel** — `badgeColor`,
  `headerColor`, `headerTextColor`, `cellColor`, `cellBorderColor`, `dotColor`, `buttonColor`, and each entry of `headerStatusColors` (its background and text). Each
  worktree of a project sits one 12-degree step further round than the one before it, so a row of
  them reads as a gradient: recognisably this project, and recognisably not each other.
  Saturation and lightness are untouched, which is why a `headerTextColor` of `#ffffff` stays
  white — a grey has no hue to move.
- **`orderPriority` becomes the project's rank plus one**, so the worktree sits directly after the
  project it was cut from instead of falling to the end. Only when the project declares a rank;
  one that sets none has worktrees that set none either.
- **`sound`, `sounds` and `addDirs` are NOT carried.** Those name paths inside the project
  directory, which the worktree has no copy of, and `addDirs` would resolve against the worktree
  and quietly grant a different set of folders.
- **[`worktreeEnv`](#worktree-env) is copied as written**, because it is a declaration rather than
  a value: the worktree is then reserved its own port and database name from it. A worktree that
  did not carry it would be the one tree of the project whose dev server still fought for 3000.

Two cases where nothing is written, both deliberate:

- **Neither file is gitignored in that repository.** Whichever one MulmoTerminal wrote would show
  up as an untracked change in the worktree's `git status` — which is not just untidy: it refuses
  to remove a worktree that has uncommitted changes, so the tree could no longer be cleaned up.
  Add `.mulmoterminal.local.json` to the repo's `.gitignore` and the next worktree gets its
  colours. If the repository ignores `.mulmoterminal.json` instead, that file is used.
- **The worktree already has a local file of its own** (you wrote it, or a previous run did). That
  file is the answer; MulmoTerminal never overwrites it. A committed *shared* config does not stop
  it — that is the file the local one is meant to layer over.

The copy is taken at creation and then belongs to the worktree. Recolour the project afterwards and
existing worktrees keep the shade they were given — edit or delete their own file to change it.

### The send button on each terminal (`cellSendButton`) {#cell-send-button}

While another agent terminal of the same repo is open — the same directory, or any of its worktrees —
a terminal shows a button on the second row of its header, after the copy button, named after that
terminal: **codex #4**. Pressing it pastes this terminal's last exchange into that one's input box and
takes you there; nothing is submitted. With several, the button says how many and opens **Talk to
another terminal…** to pick. With none, there is no button. More on the hand-off in
[Cell-to-cell conversation](conversation.html#send).

**On unless you turn it off:**

```json
{ "cellSendButton": false }
```

There is a checkbox in **Settings → Header buttons and chips**, applied at once.

### Customizing the header (buttons / chips) {#header}

Put your frequent actions on the header of a running terminal as one-click buttons, and choose
which information it shows.

> **For your first one, go to [Customizing the header](header.html)** — it walks through reading the
> header and adding a button, with screenshots. This section is the **full field reference**; the
> `${variables}`, every `when` form and pasteable recipes are in the
> [header reference](header-reference.html).

**Buttons** (`buttons`) — action buttons that act on a running session. **Only the `icon` (a Material Symbol name, or `github:repo` / `github:issue-opened` / `github:git-pull-request` / `github:play` / `github:mark-github` for GitHub's own icons) is drawn**;
`label` becomes the **hover tooltip** (and the accessible name). No text appears on screen, so write a `label` that says what the
button does. With neither `icon` nor `emoji`, you get `bolt`. `order` controls the sort.
With none set, you get a **built-in starter set**: **Open this branch's PR** (git repos, only when a PR exists). Setting `buttons` at any level **replaces the whole default set** (it is _not_ merged on top) — so listing your own, even a **shorter** list, is how you trim, reorder, or swap them.

The file and folder actions (*Insert a file path*, *Reveal in the file manager*, *Browse files in the app*, *New terminal here*) and the GitHub / GitLab links are in the [path menu](header.html#path-menu): click the directory path on the terminal's header. You can still add any of them as a button too. One difference: *Browse files in the app* **in the menu** opens the file pane beside that cell, while a button with `open.files` opens the **full-screen** Files view, because a button can name any path and the pane only shows its cell's directory.

```json
{
  "buttons": [
    { "id": "compact", "icon": "compress", "label": "Compact", "run": "input", "text": "/compact", "when": "agent == claude" },
    { "id": "gh",      "icon": "github:repo", "label": "Open on GitHub", "run": "open", "open": { "url": "https://github.com/${repo}" }, "when": "repo != " },
    { "id": "reveal",  "icon": "folder",   "label": "Reveal folder", "run": "open", "open": { "reveal": "${dir}" } },
    { "id": "build",   "icon": "build",    "label": "Build", "run": "shell", "cmd": "yarn build" }
  ]
}
```

- `run: "input"` … send `text` to the running Claude/Codex (e.g. `/compact`).
- `run: "open"` … write ONE per button. Set several and **only the first of this order** takes effect: `pr` (the current branch's PR — the server resolves it into `url`, so it beats a `url` written alongside) / `url` (browser, http/https only) / `reveal` (OS file manager: Finder/Explorer/xdg-open) / `files` (in-app explorer) / `view` (`prs`/`wiki`/`collections`/`accounting`; `diff` is accepted but has no dedicated screen and currently falls back to the files view) / `terminal` (a new terminal cell in that directory) / `pickFile` (OS file dialog, inserts the path).
- `run: "shell"` … run `cmd` in a command cell. `${variables}` in it are escaped for the shell, and the command is not sent to the browser.
- `run: "action"` … act on the cell itself — the launch panel here, a pane, the timeline, talk, or a restart; the full list is in [`run: "action"`](header.html#run-action). `"terminal-restart"` restarts the agent **in the same cell, on the same conversation**, which is how a changed MCP registration, an edited config or an updated plugin takes effect. It costs tokens to read the conversation back, and it asks nothing first, even mid-turn.
- `${variables}` … `dir` `dirName` `branch` `repo` `remoteUrl` `ahead` `behind` `dirty` `agent` `model` `task` `session`. What each holds and when it is empty: [the variable table](header-reference.html#vars). **An unknown name does not blank — `${itStaysLiteral}`**, so a typo is visible.
- `when` … `isGitRepo` / `!isGitRepo` / `var == value` / `var != value` / `var !=` (**an empty right-hand side means "has a value"**). Combine with `&&` / `||` (`&&` binds tighter); **there are no parentheses** → [every `when` form](header-reference.html#when).

**Chips** (`chips`) — reorder / hide the info chips in a grid cell header, plus custom ones. Omit it for the default set.

```json
{ "chips": ["ctx", "git", { "label": "env", "text": "⎇ ${branch}", "when": "isGitRepo" }] }
```

- **Only `git` / `work` / `diff` / `ctx` / `usage` / [`env`](#worktree-env) / `peer` respond** — shown in the order you list them; omit one to hide it. `peer` is the name the other Claude Code sessions on this machine message this one by, as an icon that copies it labelled as a session address (`the Claude Code session named "…" (reach it with SendMessage)`); nothing on a cell that is not a Claude session.
- `dir` (the project badge), `status` (the status dot) and `tools` (the row-2 tool timeline) are **structural to the cell**:
  listing them does nothing and omitting them hides nothing. The schema accepts them, so it is not an error — they are silently ignored.
- Custom `{ label, text, when }` … read-only text. **`text` is what's displayed** (it expands `${variables}`);
  `label` is the **tooltip**, as on a button.

#### `work` — which PR / issue this cell is on {#work-chip}

`#977 → #966`: the branch's pull request, and the issue that PR closes. With a screen full of
cells it is the only thing that answers "which of these is the one I asked about", which is how a
PR ends up half-finished after the cell was reused for something else.

- The issue comes from the PR's own `Fixes #966`. Without a PR, from the branch name
  (`fix/966-…`) — and only after MulmoTerminal has confirmed that issue exists, so a branch like
  `release/2026-07-28-hotfix` doesn't claim issue #2026.
- **It disappears the moment the PR is merged** (or is closed). The work is over; a badge left
  behind is worse than none.
- Before a PR exists the issue shows on its own. A cell with neither shows nothing.
- It needs `gh` installed and logged in, and a GitHub remote — same as the header's PR button.

It is in the default set, so a header you have never configured shows it. **If you set `chips`
yourself, add `"work"` to the list** — a configured list is the whole list.

### Skill menu filter (`skills`)

The header's **Skill** button (the bolt icon) lists the skills available in that directory
(`<project>/.claude/skills` and `~/.claude/skills`). Working-dir (project) skills come
first, then user-scope ones. Picking one runs the skill **in the current session**
(Claude: `/<slug>`; other agents: `Use the "<slug>" skill.`).

Set `skills` to an allowlist to show **only those slugs, in that order**. **Omit it to
show everything.**

```json
{ "skills": ["review-diff", "commit-msg"] }
```

- Skill names (slugs) must start alphanumeric and contain only `a-z 0-9 - _`; a slug that doesn't resolve is ignored.

### Mulmo menu decks (`decks`) {#decks}

The header's **Mulmo** button (beside Skill) shows a mulmoScript **deck** in the Canvas next to the
cell, without asking the agent — a viewer, so it costs no tokens.

Two sources, and it never searches your disk:

1. **`artifacts/stories/` under the workspace** — where the plugin puts the decks an agent makes.
   Always offered, nothing to configure.
2. **`decks`** — paths, relative to this file, of decks kept inside the repository.

```json
{ "decks": ["decks/launch.json", "docs/talks/retro.json"] }
```

- Paths must stay **inside the directory that declares them**. `../other-project/deck.json` and
  absolute paths are dropped: a config file travels with a clone, so a declaration names a deck in
  *this* repository.
- A path that is not a mulmoScript (no `$mulmocast`), or is not there, is dropped silently — the
  menu would open it and the server would refuse.
- Each deck is named by its own `title`, falling back to the file name. At most 50 entries.
- The menu appears on **agent cells** only, and only under a directory MulmoTerminal serves decks
  from: the workspace it was started in, plus the directories in your launcher's saved list — up to
  64 in total, skipping any that is no longer on disk. Those are read **once at startup**, so a
  repository opened for the first time needs a restart. Any other deck is still one right-click away
  in the file tree (**Open in the Canvas**).

### Outputs menu (`outputs`) {#outputs}

Folders where this project's results land — a rendered video, a generated page, a sound. The cell
header gets an **Outputs** button (beside Mulmo) that lists the newest files in them; picking one
opens it in the right pane beside the cell, as clicking that path in the terminal would.

```json
{ "outputs": ["out", "renders", "/tmp/mulmo"] }
```

- Each entry is a directory, **relative to this file or absolute**. `"."` lists this directory's own
  top level. A folder that does not exist yet is fine — it is listed once the first render creates
  it. At most 16.
- Only the **top level** of each folder is read, newest first; hidden files (`.DS_Store`) and
  subfolders are left out, as is a name the pane would read as another path. A very large folder is read
  up to a fixed number of entries, so it shows some of its files rather than stalling the header.
- Picking a file opens it exactly as clicking the same path in the terminal would: in the pane when it
  can take it, otherwise where a click goes for that kind of file.
- The button carries a **dot** when a file newer than the newest you have seen has appeared. The list
  is read again when the menu opens and when the cell's turn ends.
- The button appears whenever the key names a folder, even before the folder or anything in it
  exists — the menu then says there are no files yet.
- On agent cells and shell cells on this machine; not on a remote cell. A managed worktree does not inherit this key from its parent (the parsed paths
  are absolute and would point at the parent's folders); a committed `.mulmoterminal.json` with
  relative entries works in every tree.

### Files the phone may open (`mobileFiles`) {#mobile-files}

Which of this project's files the phone (the mulmoserver remote) can list and open — a report an
agent wrote, a PDF, a chart image. **Nothing is shared until you add this key**, the workspace
included.

```json
{ "mobileFiles": { "dirs": ["output"], "extensions": ["md", "html", "pdf", "png"] } }
```

- **`dirs`** — directories relative to this file, and inside it. `../`, an absolute path, a symlink
  that leads out, or a directory that is not there is dropped; if none is left, the key is ignored
  (Settings → Directory settings lists it under *ignored*).
- **`extensions`** — only `md`, `markdown`, `html`, `htm`, `pdf`, `png`, `jpg`, `jpeg`, `gif` and
  `webp` can be shared. Anything else you list is dropped.
- Hidden files and folders (`.env`, `.git/`) and `node_modules` are never shown.
- On the phone the list comes first, newest file at the top; a file is sent only when you open it.
  A small markdown or html file travels with the reply. A larger file is placed in **your own**
  storage area, readable only by your account, and deleted after an hour.
- An html page is shown with every network request blocked, and the images it names are embedded
  if they are inside a declared directory.
- A worktree does not inherit this key.

### How this repository's PRs are reviewed (`review`) {#dir-review}

The walkthrough, from setup to cleanup: [Hand an issue to agents and get it merged](issue-to-merge.html).

Declares how a session that drives a review should treat this repository's pull requests. Nothing
reviews automatically until the key is set.

```json
{ "review": { "reviewer": "codex", "maxRounds": 10, "requiredLgtm": 1, "skill": "mulmoterminal-review" } }
```

- **`reviewer`** — the agent that reviews: `claude`, `codex`, `antigravity`, `grok`, `muse`,
  `copilot` or `cursor`. Default `codex`.
- **`maxRounds`** — how many review rounds before a person is asked, 1 to 50. Default 10.
- **`requiredLgtm`** — how many LGTMs naming the PR's current head make it mergeable, 1 to 5.
  Default 1. Every CI check passing is always required as well.
- **`skill`** — the skill the reviewer is asked to follow for each round: a skill name, or
  `plugin:name`. Default `mulmoterminal-review`, which ships with MulmoTerminal: one complete round
  per request, every finding with its severity, every other place the same mistake appears and the
  smallest fix, and what the reviewer could not run marked as unverified. Name your own to review
  your way. Whatever the skill says, the reviewer is still asked to open its reply with the verdict
  line and post it on the PR, because that is what the rounds are counted by.
- Omit any field for its default; `"review": {}` takes all four defaults.
- If any field is wrong (an agent this app does not run, a number out of range, a misspelt field name), the **whole key**
  is ignored rather than falling back to a default reviewer, and Settings → Directory settings lists
  it under *ignored*. Settings shows a valid one as **Review**.
- The file is the only way to set it. It is read from the clone that work on the repository starts
  in, and a worktree inherits it.

With the key set, a session that drives the review asks MulmoTerminal for a reviewer, and
MulmoTerminal starts the declared agent itself, as a cell you can see, in a worktree of the PR's head
under `~/.mulmoterminal/review-worktrees/` (never your own checkout). Each round ends with a line typed
into that session: the verdict, the rounds left, and whether the merge condition is met. The reviewer
opens its reply and its comment on the PR with `REVIEW VERDICT: LGTM (head <sha>)` or
`REVIEW VERDICT: CHANGES REQUESTED (head <sha>)`. MulmoTerminal never merges; the session does. The
round count is kept over a restart of the server for as long as that session goes on running. How the rounds run, step by step:
[Hand an issue to agents and get it merged](issue-to-merge.html).

### Releases that are prepared by themselves (`release`) {#dir-release}

MulmoTerminal watches how much has been merged since the last release, and prepares the next one when it is time. Nothing happens until the key is set.

```json
{ "release": { "afterPrs": 20, "afterDays": 14 } }
```

- **`afterPrs`** — how many pull requests merged since the last version tag are enough, 1 to 40. Default 20. Any version tag starts the count anew, also one on another branch or of another package in the same repository.
- **`afterDays`** — after how many days since the last release a single one is enough, 1 to 365. Default 14. A repository that never had a release goes by `afterPrs` alone.
- Omit any field for its default; `"release": {}` takes both. If a field is wrong the **whole key** is ignored, and Settings → Directory settings lists it under *ignored*.
- It is read from the clone that work on the repository starts in, for repositories on GitHub that you may push to. When several people work on the repository with MulmoTerminal, put it in **one** person's
  `.mulmoterminal.local.json`, or more than one machine prepares the release. The same goes for two MulmoTerminal servers on one machine: run only one while a clone declares it.

What happens then: a Claude session reads every change, chooses the version, writes what the repository's own rules ask for, opens a pull request from the branch `mulmoterminal/release-prep` and has it
[reviewed](#dir-review). Then the [Overview](issue-to-merge.html) asks you whether it goes out.

- **Release it**: it merges, tags, and gives you the publish command to run. Publishing is yours, unless a workflow of your repository does it on the merge, the tag or the GitHub release: then the question says so. When it sees the version on the registry, it writes the GitHub release.
- **Not yet**: the pull request is closed. You are asked again once as much has gathered **after your answer**. Closing the session's cell says the same, except that the pull request stays open and the next session takes it up.
- While the [issue queue](issue-to-merge.html#queue) has work on the repository it waits, but not beyond twice `afterPrs`.
- After a restart it goes on where it was, in a new session when the one before is gone. Whenever a new session begins, the cell of the one before is closed, once nobody is at work there: while its agent works, or has left something running in the background, or you have another pane open in it, the new one waits. On Windows with psmux it cannot be told whether you have, so close the cell of the last release yourself. When Claude is not signed in it tries three times, then once a day.

### Closing summary for this directory (`appendSystemPrompt`)

```json
{ "appendSystemPrompt": false }
```

Whether this project's sessions are asked to end a reply with a summary. Omit it to follow the
global setting, which is on. → [Turning off the closing summary](#append-system-prompt)

## How many issues run at once (`maxIssueSessions`) {#max-issue-sessions}

The walkthrough: [Hand over several issues](issue-to-merge.html#several-issues).

A session can hand issues to implementers of its own: each one gets the issue's worktree and a cell,
and takes the issue to merge through the [review loop](#dir-review). `maxIssueSessions` in
`~/.mulmoterminal/config.json` is how many of them may run at once, across every repository. A start
past it is refused until one finishes; a merged or closed one no longer counts. When its PR is merged
or closed, MulmoTerminal also closes the implementer, its reviewer, and its local worktree and branch
(a worktree with uncommitted changes, or commits no remote has, is kept). The steps:
[Hand over several issues](issue-to-merge.html#several-issues).

```json
{ "maxIssueSessions": 3 }
```

- 1 to 8. Default 2. Anything else is taken as the default, never as "no limit".
- Each implementer starts a reviewer of its own, so the sessions running are double this.
- There is no Settings control. **Reload config file** applies a change to the next start.

## Make your own colour scheme (`themes`) {#custom-themes}

Beyond the built-ins (Midnight / Nord / Daylight / Solarized Light / Okamoto Taro / Pink), define your own in
`themes` in `~/.mulmoterminal/config.json` and it **appears in Settings' theme picker**. Picking it
recolours the whole app — grid background, headers, panels, and the terminals themselves.

The quickest way to start one needs no JSON: **Settings → Theme → Your own theme** copies the theme in
use (**Make a copy**), then shows every colour of the copy with a picker. A change is painted at once so
you can judge it on the real app; **Save** keeps it, and closing Settings without saving puts the saved
colours back. The terminal's own palette (`term`, below) is still written by hand or by the theme skill.

```json
{
  "themes": [
    {
      "id": "my-dark",
      "label": "My Dark",
      "extends": "midnight",
      "colors": { "--bg-base": "#101820", "--bg-panel": "#16202c", "--accent": "#ff8c00" }
    }
  ]
}
```

- **`extends`** — start from a built-in and write **only what you want changed**. You can omit it,
  but then `colors` has to carry **every** variable below: a partial set is not applied at all,
  because the gaps would keep the previous theme's colours and give you a mix of two palettes.
- **`id`** — lowercase, digits and dashes. **A built-in id is refused** (an entry calling itself
  `midnight` is not read, and shows up under [When a setting isn't working](#dir-settings-preview)).
- **`colors`** values must be `#rrggbb`. They go straight into CSS, so this is validated strictly.
- **Light schemes are detected, not declared.** The lightness of `--bg-base` decides it, and the
  status colours (done / waiting / error) switch to their light-background set. Nothing to write.
- **The terminal's own colours are derived**: background from `--bg-base`, text from `--term-fg`,
  selection from `--term-selection`, and the cursor from those same two — the block takes
  `--term-fg` and the character on it takes `--bg-base`, so the cursor cell is an inverted one and
  what you are pointing at stays readable. The 16 ANSI colours come from whatever `extends` names.
- **`term` overrides any of that**, in xterm's own vocabulary (→ [The terminal palette](#theme-term)).

**After editing the file, press Reload config file at the top of Settings** (or restart
`mulmoterminal`). A page reload alone does not bring in a new theme or a colour you just changed,
because the server reads this file at start. This is the step people miss while trying colours.

The twenty variables:

| Variable | What it colours |
|---|---|
| `--bg-base` | The page itself (and what decides light vs dark) |
| `--bg-deep` / `--bg-panel` / `--bg-subtle` / `--bg-elevated` / `--bg-input` | Deeper background, panels, subtle fills, raised surfaces, inputs |
| `--bg-hover` / `--bg-selected` / `--bg-selected-hover` | Hover, selected, selected-and-hovered |
| `--border` | Borders |
| `--accent` / `--accent-bg` / `--accent-bg-hover` / `--on-accent` | The accent, and text drawn on it |
| `--text` / `--text-secondary` / `--text-muted` / `--text-dim` | Four levels of text |
| `--term-fg` / `--term-selection` | Terminal text and selection |

### Setting the terminal palette outright (`term`) {#theme-term}

`colors` reaches the canvas only through those four derivations. A theme that wants a cursor of its
own — or one ANSI colour different from the base it extends — writes `term` next to `colors`:

```json
{
  "themes": [
    {
      "id": "washi",
      "label": "Washi",
      "extends": "daylight",
      "colors": { "--bg-base": "#ece7dc", "--term-fg": "#2a2622" },
      "term": { "cursor": "#b0402a", "cursorAccent": "#fffdf8" }
    }
  ]
}
```

- The keys are the ones a project's `.mulmoterminal.json` takes in its own `colors` block
  (→ [Colours for one project](#dir-colors)): `foreground`, `background`, `cursor`,
  `cursorAccent`, `selectionBackground`, `selectionForeground`,
  `selectionInactiveBackground`, and the 16 ANSI names (`red` … `brightWhite`).
- **`cursor` is the block, `cursorAccent` is the character drawn on it.** Set them as a pair, or
  the one you leave out keeps the derived value and may sink into the other.
- Values are hex, like `colors`. **A key outside that list drops the whole theme** — `term` and
  `colors` take different vocabularies, and a `--bg-base` written into `term` is the usual slip.
- A project's own `colors` still wins over this for its cells. Widest to narrowest: what `extends`
  names, then what `colors` implies, then `term`, then the directory.

### How to build one

You don't have to decide twenty colours up front. **Start with three and add only what bothers you.**

1. **Pick a base** — `"extends": "midnight"` for a dark scheme, `"daylight"` for a light one.
   Everything you don't write comes from there.
2. **Change the ground and the accent** — `--bg-base` (the page) and `--accent` (links, selected
   outlines, emphasis). Those two alone already read as a different theme.
3. **Sort out the surfaces** — `--bg-panel` (modals, cards) and `--bg-deep` (one layer back). Too
   close to the ground and a panel stops looking like a panel.
4. **Set the text** — `--text` and `--term-fg`. **Pure black or pure white rarely sits well.**
5. **Add the touch states** — `--bg-hover` / `--bg-selected` / `--border`.

Press **Reload config file** in Settings after each step to see it.

{: .highlight }
> **Take the accent from the ground's complement.** A yellow accent on a yellow ground sinks —
> links and selection outlines disappear into it. That is why the Van Gogh below puts orange on
> its wheat-yellow ground and reserves blue for selection.

### Samples

Paste any of these into `themes`. All four were actually used in the app before being written down.

![The Settings theme picker — Mondrian, Van Gogh (Arles), Picasso Blue and Matisse sitting next to the four built-ins](../images/config-custom-themes.png)

#### Van Gogh — the Arles years

Wheat-field yellow for the ground, a sunflower's centre for the accent. **All-yellow goes flat and
swallows the text**, so selection and hover carry the Arles sky instead. The text is brown rather
than black — his own outlines were.

```jsonc
{
  "themes": [
    {
      "id": "van-gogh",
      "label": "Van Gogh (Arles)",
      "extends": "daylight",
      "colors": {
        "--bg-base": "#fbf1d3",  // pale wheat; also what decides light vs dark
        "--bg-deep": "#f0dfa8",
        "--bg-panel": "#fffcf0",
        "--bg-subtle": "#f8ecc4",
        "--bg-elevated": "#fffcf0",
        "--bg-input": "#fffdf7",
        "--bg-hover": "#f6e2a2",
        "--bg-selected": "#cfe0f7",  // the Arles sky — the complement of all that yellow
        "--bg-selected-hover": "#b6d1f2",
        "--border": "#c08a1e",  // the ochre outline of a sunflower
        "--accent": "#c05f00",  // a sunflower's centre
        "--accent-bg": "#c05f00",
        "--accent-bg-hover": "#a44f00",
        "--on-accent": "#fffcf0",
        "--text": "#3a2c10",  // brown, not black — his own outlines
        "--text-secondary": "#57451a",
        "--text-muted": "#7b6835",
        "--text-dim": "#9c8a5c",
        "--term-fg": "#3a2c10",  // the terminal takes the same brown
        "--term-selection": "#f5d98a"
      }
    }
  ]
}
```

#### Mondrian

Off-white with **black borders**, a red accent, and primary yellow for selection. Pushing
`--border` all the way to black is what makes the screen divide like one of the compositions.

<details markdown="1">
<summary>Show the JSON</summary>

```json
{
  "id": "mondrian",
  "label": "Mondrian",
  "extends": "daylight",
  "colors": {
    "--bg-base": "#f4f1ea",
    "--bg-deep": "#e7e3d9",
    "--bg-panel": "#ffffff",
    "--bg-subtle": "#f7f5f0",
    "--bg-elevated": "#ffffff",
    "--bg-input": "#ffffff",
    "--bg-hover": "#ffe8a3",
    "--bg-selected": "#ffd60a",
    "--bg-selected-hover": "#f5c400",
    "--border": "#14110f",
    "--accent": "#d10a11",
    "--accent-bg": "#d10a11",
    "--accent-bg-hover": "#a90810",
    "--on-accent": "#ffffff",
    "--text": "#14110f",
    "--text-secondary": "#2b2722",
    "--text-muted": "#5d564c",
    "--text-dim": "#8a8175",
    "--term-fg": "#14110f",
    "--term-selection": "#ffe066"
  }
}
```

</details>

#### Picasso — the Blue Period

One blue throughout, with ochre kept for the accent. It is a dark theme, but a bluish white
(`#dbe7ef`) for `--text` gives it a coldness Midnight doesn't have.

<details markdown="1">
<summary>Show the JSON</summary>

```json
{
  "id": "picasso-blue",
  "label": "Picasso Blue",
  "extends": "midnight",
  "colors": {
    "--bg-base": "#0d2438",
    "--bg-deep": "#081a2a",
    "--bg-panel": "#12344e",
    "--bg-subtle": "#173f5c",
    "--bg-elevated": "#143a47",
    "--bg-input": "#071624",
    "--bg-hover": "#1c4d70",
    "--bg-selected": "#215a82",
    "--bg-selected-hover": "#2a6d9c",
    "--border": "#1e4c6b",
    "--accent": "#e0a33e",
    "--accent-bg": "#b8802a",
    "--accent-bg-hover": "#cf9333",
    "--on-accent": "#0d2438",
    "--text": "#dbe7ef",
    "--text-secondary": "#b9cfdd",
    "--text-muted": "#89a4b6",
    "--text-dim": "#65808f",
    "--term-fg": "#dbe7ef",
    "--term-selection": "#1c4d70"
  }
}
```

</details>

#### Matisse

Cream ground, shocking pink. **Borders and selection go green** — the complementary pairing of the
cut-outs. The accent is loud, so `--text` is a greenish black to steady it.

<details markdown="1">
<summary>Show the JSON</summary>

```json
{
  "id": "matisse",
  "label": "Matisse",
  "extends": "daylight",
  "colors": {
    "--bg-base": "#fdf6ec",
    "--bg-deep": "#f2e7d8",
    "--bg-panel": "#ffffff",
    "--bg-subtle": "#fbf0e2",
    "--bg-elevated": "#ffffff",
    "--bg-input": "#ffffff",
    "--bg-hover": "#ffd9e4",
    "--bg-selected": "#bfe3c9",
    "--bg-selected-hover": "#a5d8b4",
    "--border": "#1f6f4a",
    "--accent": "#e5397f",
    "--accent-bg": "#c92c6c",
    "--accent-bg-hover": "#e5397f",
    "--on-accent": "#ffffff",
    "--text": "#16281f",
    "--text-secondary": "#284437",
    "--text-muted": "#4f6b5c",
    "--text-dim": "#7d9487",
    "--term-fg": "#16281f",
    "--term-selection": "#bfe3c9"
  }
}
```

</details>

### When it doesn't work

| What you see | Why |
|---|---|
| **It isn't in the picker** | The `id` matches a built-in, a colour isn't valid, or there is no `extends` and colours are missing. None of those are read |
| **Edits change nothing** | The server wasn't restarted and the file wasn't reloaded. The global config is read at start, so after a hand-edit restart the server or press **Reload config file** in Settings |
| **You picked it and got the default** | The definition isn't being found; the theme picker says so |
| **Status colours are hard to read** | Light vs dark is derived from `--bg-base`. A mid-tone ground can land on the wrong side — commit to light or dark |
| **Panels have vanished** | `--bg-panel` is too close to `--bg-base` |

A project's `.mulmoterminal.json` can name your theme in [`theme`](#per-dir) too — but that pins
**only the terminal palette** for that directory's cells; the chrome around them stays on whatever
Settings selected.

**If the selected theme is missing** — another machine, a deleted definition — the app paints the
default and Settings says why. The selection itself is kept, so the moment the definition is back
you are on your own colours again.

## Enter — submit vs. newline (`terminalSubmit`) {#terminal-submit}

Whether **Enter submits** your prompt or **inserts a newline** is decided by Claude Code (its
TUI), from the *bytes* the terminal sends it — not by MulmoTerminal. Two byte sequences are in
play:

- **CR** (`\r`) — what a bare **Enter** sends.
- **ESC + CR** (`\x1b\r`) — what **Option/Alt+Enter**, and MulmoTerminal's **Shift+Enter**, send.

Claude Code's **standard** binding reads **CR = submit** and **ESC+CR = newline**. That is
MulmoTerminal's default, so **you don't need this setting unless you have changed it**. Some people
rebind Claude Code the other way round (**CR = newline, ESC+CR = submit**); for them Shift+Enter
would *submit* the prompt, and the phone's "send" would only *type* the text without submitting it.
`terminalSubmit` makes both the keyboard and the phone follow your binding.

```jsonc
{ "terminalSubmit": "cr" }      // default: Enter submits, Shift+Enter makes a newline
{ "terminalSubmit": "esc-cr" }  // reversed: Enter submits with ESC+CR, Shift+Enter makes a newline
```

| Mode | Enter | Shift+Enter · Option/Alt+Enter | Phone "send" (remote view) |
|---|---|---|---|
| `cr` (default) | submit (`\r`) | newline (`\x1b\r`) | submits with `\r` |
| `esc-cr` | submit (`\x1b\r`) | newline (`\r`) | submits with `\x1b\r` |

In **both** modes the *meaning* is the same — **Enter submits, Shift/Option+Enter make a newline** —
only the bytes differ, so they match your Claude binding.

### Which one do I need?

Almost everyone wants the default (`cr`) — leave it unset. Choose `esc-cr` **only if, in
MulmoTerminal, Shift+Enter *submits* your prompt instead of adding a line** (equivalently: a bare
Enter drops to a new line instead of submitting). That is the tell-tale sign your Claude Code is on
the reversed binding. If you're unsure, keep `cr`; switch to `esc-cr` only if Shift+Enter misbehaves.

### How to set it

The quick way is **Settings → Terminal keys**, which offers both modes worded as behaviour. It
takes effect at once, for the keyboard and the phone alike.

By hand instead:

1. Open `~/.mulmoterminal/config.json` (create the file if it doesn't exist) and add the key at the
   top level — for the reversed binding:
   ```json
   { "terminalSubmit": "esc-cr" }
   ```
2. Press **Reload config file** at the top of Settings (or restart `mulmoterminal`).
3. Verify: a bare **Enter** submits, and **Shift+Enter** drops to a new line.

An invalid value (a typo, or anything other than `"cr"` / `"esc-cr"`) is ignored and falls back to
`"cr"`, so a mistake never leaves Enter in a broken state.

### Notes

- **Claude sessions only** — `terminalSubmit` describes *Claude Code's* binding, so it only affects
  Claude cells. A **shell**, **codex**, or command cell always submits with a plain Enter (`\r`),
  even in `esc-cr` mode — a reversed setting never rewrites a shell's Enter.
- **Prompts MulmoTerminal sends for you** — a session that starts with a first prompt already in
  it (a **Skill** launch button, a chat opened from a collection or custom view) has that prompt
  typed into the box and submitted for you, and that submit follows the mapping too.
- **Smartphones** — a soft keyboard can only send a bare **Enter** (there is no Shift+Enter, and on
  Android the Return key often isn't even a normal Enter). So on a phone Enter follows the table
  above and you can't insert a newline from the on-screen keyboard; compose multi-line prompts from
  the remote view's text box instead.
- **Japanese / other IME input** — while the IME is composing, **Enter confirms the candidate** and
  is never taken as submit or newline, in either mode. Your CJK input is unaffected.

## The tmux prefix key (`tmuxPrefix`) {#tmux-prefix}

Each cell runs inside a dedicated tmux so the session survives a restart. tmux listens for a **prefix
key** (by default **Ctrl+B**) and reads the key after it as a tmux command. That collides with
**Ctrl+B = "one character left"**, which the shell's line editor, Claude Code's input box and the macOS
text system all use: the first press looks ignored, and the key you press next (`c`, `%`, `d`) runs a
tmux command instead of reaching your agent. MulmoTerminal never uses the prefix, so it is **off by
default** and every key goes to the agent.

```jsonc
{ "tmuxPrefix": "none" }   // default: no prefix, every key goes to the agent
{ "tmuxPrefix": "C-b" }    // tmux's own default
{ "tmuxPrefix": "C-]" }    // a prefix that does not collide with cursor keys
```

- A value is `none`, or Control plus one of `a`-`z`, `Space`, `]`, `_`, `^`, `@`. Anything else falls back to `none`.
- Change it only if you attach to the sessions yourself (`tmux -L mulmoterminal attach`) and want tmux's
  keyboard commands, such as detach with `Ctrl+B d`. The mouse wheel scrolls history in every setting.
- Saving applies to the tmux server already running; no restart. **Settings → Terminal keys** has a picker for
  the three values above.


## Notification sounds (`soundKinds` / `sounds`) {#sounds}

Seven moments can beep, each with its own sound and its own switch. Running many agents at once
is what turns notifications into noise, so **only the first two are on by default** — the rest
are opt-in, from **Settings → Notification sounds** or the config file.

| Kind | When | Default |
| --- | --- | --- |
| `finished` | the turn ended and the output is unread | **on** |
| `waiting` | it stopped to ask — a permission prompt or a question | **on** |
| `command-done` | a Run cell's command exited 0 | off |
| `command-failed` | a Run cell's command exited non-zero, or never started | off |
| `session-exited` | a session's terminal ended — **including when you close the cell yourself** | off |
| `worker-failed` | a hidden background worker ended without ever completing a turn | off |
| `pr-ci-failed` | a directory's PR went red. Only seen **while the roster is on screen**, since that is what polls the phase | off |

```jsonc
{
  "soundKinds": ["waiting", "command-failed"], // beep ONLY when called, or when a build breaks
  "sounds": {
    "waiting": "preset:coin",
    "command-failed": "preset:gong"
  }
}
```

A **Run cell** is the one-shot cell a `script.json` entry or a `run:"shell"` header button
opens. A shell launcher cell keeps an interactive shell alive, so nothing marks where a command
inside it ended — those two kinds never fire there.

`"soundKinds": ["waiting"]` is the setting to reach for first if eight parallel sessions are
wearing you out: you still get called, and nothing else interrupts.

### What each one plays

- **A preset** — `preset:<id>`, one of `chime` `coin` `cheep` `door` `gong` `magic` `meow`.
  They are fetched once into `~/.mulmoterminal/sounds/` and read from there afterwards, so a
  preset keeps working offline. Nothing is downloaded until you pick one.
- **Your own file** — an absolute path, per kind in `sounds` or as the all-kind `soundFile`.
- **Nothing configured** — a built-in chime, synthesized in the browser, with a different
  two-note figure per kind (rising when you are being called, falling when something ended).

A kind with no `sounds` entry falls back to `soundFile`, and a project's own
`.mulmoterminal.json` wins over both — see [Per-project](#per-dir).

## Terminal font — when CJK text looks wrong (`fontFamily`) {#font-family}

The font every terminal renders in. Set it in **Settings → Terminal font**, or put a CSS
font-family stack in `~/.mulmoterminal/config.json`:

```json
{ "fontFamily": "'Cica', 'MS Gothic', monospace" }
```

Then **restart `mulmoterminal`** (or press **Reload config file** in Settings) and reload the browser tab. The global config is read at
server startup, so a hand-edit doesn't reach the browser until it restarts or is reloaded — the same caveat as
[`keymap`](#keymap) and [`terminalSubmit`](#terminal-submit), and the usual reason a new key looks
like it "didn't work". The **per-directory** key ([below](#per-dir)) needs no restart, but it is not
picked up by a file watcher either — see [below](#per-dir-font) for when it re-reads.

Name the fonts **as your OS lists them**, most-wanted first, and the browser uses the first one that
is installed. Unset (the normal case) you get the built-in stack: **JetBrains Mono → Fira Code →
Menlo → Consolas**, followed by CJK faces for Japanese, Korean, and Chinese, ending in `monospace`.

A **directory** can pin its own with `fontFamily` in its `.mulmoterminal.json` ([below](#per-dir)),
which wins over this one. Unlike the font **size** — a display preference the Settings modal keeps
**per browser** — this is a single value for the whole host, because it names *fonts*, and which
fonts exist belongs to the machine rather than to the phone or laptop looking at it.

### Choosing a font for CJK

Pick one whose **fullwidth glyphs are exactly twice the width of its Latin ones**. The terminal
reserves exactly two columns for a fullwidth character, so a face that disagrees tears every
box-drawing frame — which is most of what an agent TUI draws. Fonts built for this include
**Cica**, **HackGen**, **Sarasa Mono J**, **Noto Sans Mono CJK JP**, **MS Gothic**, and
**BIZ UDGothic**.

### If it doesn't take

- **Nothing changed at all, for any font.** You probably haven't restarted the server or pressed **Reload config file**. The global
  config is only read at startup and on that reload — see above. (A per-directory `fontFamily` needs no restart, but a
  hand edit still needs a browser reload — see [Terminal font](#per-dir-font).)
- **Nothing changed for one font.** It isn't installed under that exact name, so the browser skipped
  it and fell through to the next one. Check the spelling against your font book.
- **The whole value was ignored.** A stack is validated as one unit — if any entry is unusable, the
  whole thing is dropped and the built-in stack applies, rather than half of it taking effect.
  Characters CSS treats as syntax (`;` `{` `}` `(` `)` `<` `>` `\` `/` `@` `!`) are rejected, and
  quotes must be a matching pair around a whole name.
- **Everything went proportional.** That is the browser's default font, which means no name in the
  stack matched. MulmoTerminal appends `monospace` when you name no generic family, so this should
  only happen if you ended the stack with a proportional one yourself.

## Copy just by selecting (`copyOnSelect`) {#copy-on-select}

Drag over some terminal output and it is on your clipboard the moment you let go — no key pressed.
The same behaviour PuTTY and iTerm2 have always had, and what Windows Terminal calls `copyOnSelect`.

**Off unless you ask for it**, because it changes your clipboard when you may only have meant to
highlight something while reading.

```json
{ "copyOnSelect": true }
```

There is a checkbox in **Settings → Terminal keys**, applied at once. After a hand edit of the
file, press **Reload config file** in Settings (or restart the server and reload the tab).

It coexists with the [`copy` keymap action](#keymap): keep `copy` bound as well if you also want a
key for it, for instance to copy a selection made with the keyboard.

Two things it deliberately does **not** copy, both to protect what you already had on the clipboard:

- **A selection that is only whitespace** — dragging across empty terminal space would otherwise
  replace your clipboard with a run of spaces, silently. Use the `copy` binding if you really want
  the indentation.
- **The same text twice in a row**, which would only add a duplicate to your OS clipboard history.

{: .note }
> **Over plain `http://`, browsers give a page no clipboard access at all** — the API is restricted
> to `https://` and `localhost`. MulmoTerminal falls back to asking xterm to copy the selection the
> way the keyboard shortcut does, which does work there, but it needs the terminal to still hold the
> keyboard focus. If a drag does not seem to land while you are on `http://<some-ip>:PORT`, that is
> where to look first. Reaching the app at `http://localhost:PORT` has no such limit.

## A clicked path opens the pane beside its cell (`fileLinkOpensPane`) {#file-link-opens-pane}

A file path an agent prints becomes a link, and a click on it opens the file in the **Files pane
beside that terminal** — beside an enlarged cell, and on the tiled grid too, where the pane opens
beside the tile that printed the path (or moves to it) the way the tile's menu would open it.

**On unless you turn it off.** Turn it off if one click rearranging the grid is not what you want:
a click on the tiled grid then goes where it went before — a new browser tab for Markdown, JSON,
tables and pictures, the in-app Files view for source — unless a pane is already open beside that
tile, which still takes it. Beside an enlarged cell nothing changes either way, and the
**right-click** menu on a path offers every destination whatever this is set to.

```json
{ "fileLinkOpensPane": false }
```

There is a checkbox in **Settings → Terminal keys**, applied at once. After a hand edit of the
file, press **Reload config file** in Settings, as for [`copyOnSelect`](#copy-on-select).

## The conversation pane over the terminal (`conversationPaneCoversTerminal`) {#conversation-pane-covers-terminal}

The conversation pane (the cell header's **History** menu) opens **beside the enlarged terminal**, so
you can read earlier turns, copy a command or see a table drawn properly while you type. Its expand
button gives it the whole width. That is not remembered: the next time the pane comes on screen, whether
opened again or uncovered by closing a pane over it, it is beside the terminal.

Set this to have it open over the terminal every time. **Off unless you turn it on.** The expand
button then puts it back beside the terminal.

```json
{ "conversationPaneCoversTerminal": true }
```

There is a checkbox in **Settings → Terminal keys**; it applies the next time the pane opens. After a
hand edit of the file, press **Reload config file** in Settings, as for [`copyOnSelect`](#copy-on-select).

## Answering from a side pane (`questionPaneEnabled`) {#question-pane}

When a Claude session stops to ask you something — the `AskUserQuestion` dialog you normally answer
with the arrow keys — the same choices appear as **buttons in a pane beside the enlarged terminal**.

**Off unless you ask for it**, because answering from the pane types into the live dialog: it presses
the arrow keys and Enter in the terminal on your behalf, and a pane driving your keyboard is not
something to arrive by default.

```json
{ "questionPaneEnabled": true }
```

There is a checkbox in **Settings → Terminal keys**. Unlike [copy-on-select](#copy-on-select), a hand
edit of the file needs **no restart and no reload** — the server reads this one from disk for each
question, so the next question your session asks will already use the new setting.

- **The terminal dialog does not go away, and this does not replace it.** The pane is a second way to
  answer the same dialog, so whichever end you use first wins. If you prefer the keyboard you will
  never notice the pane is there.
- **The pane opens by itself on the ENLARGED cell** when that session asks something, and its
  buttons disappear as soon as the question is answered — in the terminal, in the pane, or with Esc.
- **A question that arrives while its cell is tiled is not lost.** The rule is not "it opens when
  the question arrives" but **"the enlarged cell shows the question it is blocked on"** — so
  enlarging that cell later brings the pane up, and so does a reload or a dropped connection
  recovering, which is why you do not lose a question by refreshing the page. It has no button of
  its own; there is nothing to press.
- **Two different ways for the pane to go, and only one of them is remembered.** When the question
  itself ends — answered in the terminal, answered in the pane, or cancelled with Esc in the
  terminal — the pane goes because there is nothing left to answer. **Closing the pane with its own
  hide button** is the other one: that is you saying you will answer in the terminal, so it is
  remembered for that dialog and returning to the cell does not put it back. Either way the next
  question in that cell opens normally.
- **Claude sessions only.** A codex or shell cell never opens the pane.
- **This is the pane, not the phone.** MulmoTerminal on a phone answers the same questions whether
  this is on or off. The switch exists because a pane types into the terminal you are sitting at —
  and on the phone, nobody is at that keyboard.

With the switch off, questions are not sent to the browser at all, so there is no pane to reveal.

## Keyboard shortcuts (`keymap`) {#keymap}

Keyboard shortcuts are **opt-in**. There are no defaults: with no `keymap` in `config.json`, nothing is
bound and no key is intercepted. That is deliberate — **every key you bind is a key the program inside the
terminal stops receiving**, and only you know whether that trade is worth it for your workflow.

The quickest way to bind one is **Settings → Keyboard shortcuts → Change** on its row: press the keys, and
it is saved and works at once. **Clear** removes it. A binding that would stop MulmoTerminal from starting
is refused there, and one the browser keeps for itself is saved with a warning. Two-key sequences and
`send` entries are still written in the file (or with `/mulmoterminal-keys`).

```json
{
  "keymap": {
    "zoom-next": "PageDown",
    "zoom-prev": "Shift+PageUp"
  }
}
```

### Actions

| Action | What it does | Needs a zoomed cell |
|---|---|---|
| `zoom-toggle` | **Enlarge / collapse** — the only action that does. Enlarges the terminal the cursor is in, and collapsing leaves the cursor there | no |
| `zoom-next` | Move the enlargement to the **next** terminal in the on-screen order | yes |
| `zoom-prev` | Same, to the **previous** one | yes |
| `focus-next` | Move the **cursor** to the **next** terminal in the tiled grid, switching page at the edge. The un-zoomed counterpart of `zoom-next`: the keyboard moves, the layout does not. Stops at the ends, and skips an empty launch cell | no — and it declines while one IS enlarged |
| `focus-prev` | Same, to the **previous** one | no — and it declines while one IS enlarged |
| `next-attention` | **Move to the next terminal worth looking at** — awaiting input first, then finished-and-unreviewed, then idle; cells mid-turn are skipped. Cycles. **Never enlarges or collapses**: zoomed it moves which terminal is enlarged, un-zoomed it moves the keyboard focus there (the focused cell lifts), switching page if needed | no |
| `mark-unread` | **Mark unread / read** — the cockpit roster row menu's item, from the keyboard. An idle terminal is marked unread (green, with no sound and no push), a finished or waiting one read; one mid-turn is left alone. Acts on the enlarged terminal, or un-zoomed on the one the cursor is in — where `next-attention` lands. Does nothing on a command or launcher cell, or one not yet started | no |
| `terminal-new` | Open the **launch panel** on the default workspace (same as the toolbar's **＋**) | no |
| `terminal-new-here` | Open the **launch panel** on the current terminal's working directory (same as the **＋** on its second header row). With no terminal in view it falls back to the workspace rather than doing nothing | no |
| `terminal-new-adjacent` | Start a **shell** in the current terminal's working directory, straight away — no form to fill in. The closest thing to "split this terminal" | yes |
| `terminal-close` | **Close** the current terminal (same as its close button) | yes |
| `terminal-restart` | **Restart the agent** in the current terminal — same cell, same directory, same conversation. Costs a resume, and interrupts a turn in progress | yes |
| `terminal-move-prev` / `terminal-move-next` | **Move the current terminal** one place earlier / later — left / right in the grid and the thumbnail strip, up / down in the roster. **Manual order only**; in auto or priority order it does nothing (the palette says so) | no — un-zoomed it moves the cell the cursor is in |
| `terminal-timeline` | Open the current terminal's **activity timeline** (Claude sessions only) | no — un-zoomed it acts on the cell the cursor is in |
| `terminal-talk` | **Talk to another terminal** from the current one | no — un-zoomed, the cursor's cell |
| `terminal-park` | **Set the current terminal aside**, or wake it | no — un-zoomed, the cursor's cell |
| `terminal-send-turn` / `terminal-send-since` / `terminal-bring-turn` / `terminal-bring-since` | **Send** the current terminal's last exchange / everything since the last relay to its partner (another agent terminal in the same directory or another worktree of the same repo) and go there, or **bring** the partner's here. Several partners open the Talk menu to choose | no — un-zoomed, the cursor's cell |
| `terminal-copy-code` / `terminal-insert-path` / `terminal-reveal` / `terminal-voice` / `terminal-diff` / `terminal-note` | On the current terminal: **copy the last code block** / **insert a file path** / **open its directory** in the file manager / **voice input** on-off / the **changes panel** / its **note** — the same as the row-2 buttons and the path menu | no — un-zoomed, the cursor's cell |
| `pane-files` / `pane-prompts` / `pane-transcript` / `pane-tools` / `pane-canvas` / `pane-collections` | Open or close that **pane** beside the current terminal — the same panes as its History and Tools menus. On a tiled cell it opens to the right of the grid, enlarging nothing | no — un-zoomed, the cursor's cell |
| `files-find` | **Open a file by name** in the Files pane beside the current terminal — type part of a name or path, pick from the list, and it opens with the tree expanded to it. In a git repository the candidates come from git, so `.gitignore` applies; elsewhere the tree is walked, no ignore file is read, and only directories nobody authors by hand (`node_modules`, virtualenvs, caches) are skipped. Opens the pane first if it is not already up | yes — or the full-screen Files view is open |
| `files-search` | **Search inside the files** of that project — the companion to `files-find`. Matches are grouped by file with the matching lines under them; picking one opens the file and puts the cursor on that line. The query is literal by default, with toggles for regular expressions and for matching case; otherwise case is smart — a lower-case query matches either case, one with a capital in it does not. In a git repository `.gitignore` applies, and a file your agent created a moment ago is searched too; elsewhere no ignore file is read. A file you have open with unsaved edits is searched from what is on your screen rather than from disk — in literal mode; with the regex toggle on it is left out instead, with a note asking you to save it, since running a half-typed pattern on the page can freeze it. Its out-of-date matches from disk are dropped either way. What you typed is emphasised in every line, a line whose match falls past the edge of the row is scrolled to it, and the result you are on opens onto the lines around it. Opens the pane first if it is not already up | yes — or the full-screen Files view is open |
| `files-tab-close` | **Close the tab in front** in the Files pane, saving it first; the tab beside it comes forward, and closing the last one leaves the pane empty. Does nothing while the pane is closed — it does not open it | yes — or the full-screen Files view is open |
| `files-tab-next` | **Bring the next tab forward** in the Files pane, going round from the last to the first. The file you leave is saved, as switching tabs always does. Does nothing while the pane is closed | yes — or the full-screen Files view is open |
| `files-tab-prev` | **Bring the previous tab forward** — the mirror of `files-tab-next` | yes — or the full-screen Files view is open |
| `files-insert-selection` | **Put `@file#L10-20` for the selected lines at the enlarged terminal's prompt** (the file alone when nothing is selected, or in Preview), as the pane's **@** button does. Not sent. Unsaved edits are saved first, so the numbers match the file the agent reads; if that save loses to another writer, nothing is inserted and the conflict banner shows. Relative when the terminal is in the pane's directory, absolute otherwise. Does nothing while the pane is closed | yes |
| `command-palette` | **Open the command palette** — every action above (except `copy` / `paste`) by name, with the key it is bound to. Type part of a name or the action id (`find`, `zoom`), then `Enter`; an action that cannot run in the current view is greyed out with the reason. It also lists the app's **screens** (Terminals, Collections, Wiki, Files, …) — picking one goes there, from any screen — and the grid's **terminals** by path: type part of it (`term4` finds `~/ss/llm/mulmoterminal4`, the memo and summary count too) to go to that terminal — and each **Settings section**, which opens Settings on it — and it switches the **theme**, the app's **language**, the **sound**, the **enlarged view** (roster or strip) and the **cell order** in place. It also lists the header buttons and [`commands`](header.html#commands) of the terminal it acts on, and every collection's own actions ("Invoices: Summarise"), which start the chat the collection's button would, and "New terminal: &lt;dir&gt;" for the workspace and each recent directory, opening the default agent there (a custom default agent opens Claude instead), and "Start &lt;agent&gt; here" for each Agent Picker option (custom agents included) and "Launch: &lt;label&gt;" for each of your `launchers`, which start in the directory of the terminal it acts on — or the workspace when there is none — next to that terminal, and "Resume: &lt;title&gt;" for each past conversation of that directory in the default agent's history (Claude's for a custom default or Shell), leaving out one already open or held elsewhere. Each **Wiki page** is listed too ("Wiki: &lt;title&gt;", found by its title, slug, description or tags), and picking one opens it. Where the GitHub view is set up (Settings → Pull request repos), the open **PRs and Issues** of those repos are listed as "PR #12: &lt;title&gt;" / "Issue #34: &lt;title&gt;", found by title, repo or number (type the number bare or after the repo, `app#12`, since a leading `#` searches file contents), and picking one opens it in a new tab on its forge (GitHub, or GitLab for a GitLab repo). The list is read on the first opening and reused for a few minutes. The **recent prompts you sent** in the terminal it acts on (the same window the Prompts pane shows) are listed too, newest first, as "Prompt: &lt;first line&gt;" and found by any of their text; picking one brings that terminal forward and puts the prompt back at its input without sending it, so you can edit it first. The terminal it acts on also offers its **Run menu's scripts** as "Run: &lt;name&gt;" (found by name or command) and its **Skill menu's skills** as "Skill: /&lt;name&gt;"; picking one does what the menu does — a script runs in a new command cell, a skill is sent into that terminal's session. A command or launcher cell has neither menu, so it lists neither. **Tab** on a row opens its other actions: run it, add it to or remove it from the favorites (saved to the config), or copy its key; Esc goes back to the rows. Short names and pinned rows can be written in the global config as `paletteAliases` / `paletteFavorites` (the keys skill lists the row keys): an exact alias puts its row first, and favorites come first with nothing typed. Rows you pick often and recently come first — with nothing typed, and among rows that match equally well — remembered in this browser once the pick has actually run; a worse match is never lifted over a better one. Terminals, launchers, a terminal's commands, collection actions, Wiki pages, the sound switch, past prompts, scripts, skills and the `/` / `#` rows are not remembered, because what they point to can change between openings or terminals. Start with `>` to search only what runs — the actions, those commands, the collection actions, the new-terminal, start, launch and resume rows, and the scripts and skills —, `@` for terminals only, `/` to open the Files pane's **find by name** already filled in with what follows, `#` to open its **search in files** the same way (both need an enlarged terminal, as those actions do, or the full-screen Files view open; a terminal outside your home folder is found by its absolute path after `@`, since a leading `/` means file names), or `?` for the list — and the key opens it on every screen, not only the grid (a single key; a two-key sequence works on the grid only). The toolbar's **Commands** button opens it too, so it needs no binding — and so does a search box in the middle of the top bar, if you switch it on in Settings under **Grid header read-outs** (`paletteSearchBox`). VS Code's key for it is free here — on a Mac write it `"Cmd+Shift+p"`, lowercase ([below](#macos-keys)) | no |
| `focus-mode` | **Focus mode** — the app full screen, and in Chrome, Edge or Arc the browser's **tab keys locked** (`Cmd`/`Ctrl`+`W`, `T`, `N`, `Shift`+`T`), so a binding on them — spelled as the browser reports the key: `"Cmd+w"` or `"Cmd+Shift+t"` on a Mac (lowercase while Cmd is held), `"Ctrl+w"` or `"Ctrl+Shift+T"` elsewhere; the startup warning says which — otherwise one [that cannot be bound](#combinations-that-cannot-be-bound) — reaches your keymap. Only those keys are taken (on a non-QWERTY layout, the keys that type `w`, `t` and `n` there as well): `Esc` still leaves full screen, as does pressing this key again. Safari and Firefox have no Keyboard Lock, and no browser offers it to a page opened over plain `http` from another machine (only `https` or `localhost`): the screen goes full and a notice says the tab keys still belong to the browser. On the Terminals screen, by its key or the command palette | no |
| `screen-terminals` / `screen-collections` / `screen-feeds` / `screen-accounting` / `screen-files` / `screen-wiki` / `screen-prs` / `screen-rooms` / `screen-blueprints` / `screen-worklog` / `screen-skills` / `screen-library` / `screen-processes` / `screen-usage` / `screen-automations` / `screen-overview` | **Go to that screen** — the toolbar's doors and the More features menu. PRs, Rooms and Worklog do nothing until they are set up, as the toolbar leaves them out. Works on **every screen**, not only the grid (a single key; two-key sequences only on the grid) | no |
| `screen-toggle` | **Go back and forth** between the screen opened last (Library, Skills, Rooms, Files, …) and the view it was opened from. The screen comes back as it was left. Does nothing until a screen has been opened. Works on every screen (single keys; two-key sequences only on the grid) | no |
| `settings-open` | Open **Settings** | no |
| `sound-toggle` | Turn the **notification sound** on / off (the toolbar's speaker) | no |
| `confetti` | Throw **confetti** over the page — a mix of three styles picked at random from your list ([below](#confetti)) | no |
| `view-toggle` | Switch the **enlarged view** between the roster and the thumbnail strip | no |
| `order-auto` / `order-manual` / `order-priority` | Set the **cell order** (the toolbar's order menu) | no |
| `page-next` / `page-prev` | Show the **next / previous page** of the tiled grid (9 terminals a page). Does nothing past the last page or before the first; also in the command palette | no |
| `terminal-reopen` | **Reopen the terminal closed most recently**, beside the current one. An agent's conversation is resumed; a shell comes back as a new shell in the same directory. Every recently closed terminal is also in the command palette as "Reopen: …" | no |
| `copy` | **Copy** the terminal's selection. Acts only when something IS selected — with no selection the key reaches the shell untouched, which is what makes `Ctrl+C` bindable here without losing **interrupt** | no |
| `paste` | **Paste** into the terminal | no |

Most actions need a terminal to act *on*, and the zoomed cell is the only one the grid can name — an
un-zoomed grid has no "current terminal", so those do nothing rather than guessing. **Bind at least one
of `zoom-toggle` / `next-attention`**: without a way in, every "needs a zoomed cell" action stays out of
reach until you click **Expand** with the mouse. The zoom moves **stop at
both ends** instead of wrapping. See [Basics → switching the enlarged terminal](basics.html#keyboard-zoom-switch).

`focus-next` / `focus-prev` are the exception in that column: they walk the **tiled** grid, where the
cursor is the "current terminal", so they are the pair that needs *nothing* enlarged.

{: .note }
> **Do not put both pairs on one key.** `focus-next` and `zoom-next` are the same gesture in the two
> view states, so binding them to one keystroke looks like it would cover both — it does not. One
> keystroke resolves to one action, the earlier of the two in the table above, and the other never
> fires in either state. Starting the server prints a warning saying which one lost. Give the two
> pairs different keys.

{: .warning }
> **`terminal-close` closes immediately, with no confirmation** — the same as clicking the cell's close button, which
> ends that session. Bind it to something you won't hit by accident. `terminal-reopen` brings the last one back.

{: .warning }
> **`terminal-restart` also acts immediately.** It kills the agent even mid-turn, and the conversation
> then has to be read back from its transcript — real tokens, not a free reload. It is for the moment
> you change an MCP server, a config file or a plugin and need the running agent to see it.

{: .note }
> **Neither `files-find` nor `files-search` needs a binding to be reachable.** The Files pane's own
> header has a button for each, so bind these only if you want them from the keyboard. On a Mac,
> `Cmd+P` is the browser's Print and cannot be taken — pick something else for `files-find`.
> `Cmd+Shift+F` / `Ctrl+Shift+F`, the key VS Code uses for search-in-files, is free here.

{: .note }
> **The tab keys cannot have VS Code's.** `Cmd+W` / `Ctrl+W` close the browser tab and `Ctrl+Tab`
> switches browser tabs — the page never sees them. A sequence after the prefix you already use
> reads well: `"files-tab-close": "Cmd+k w"`, `"files-tab-next": "Cmd+k ]"`,
> `"files-tab-prev": "Cmd+k ["`. The tabs' own × and ←/→ work without any binding.

### Ready-made keymaps

Nothing is bound by default, so start from whichever of these matches the muscle memory you
already have and edit from there. Every key below is checked against the traps in
[Combinations that cannot be bound](#macos-keys).

**Or let Settings add one.** **Settings → Keyboard shortcuts → Recommended keys** lists what it would
add for the platform your browser is on and adds it in one click: on a Mac the Up/Down pair of
**Arrows** below plus the line-editing `send` entries (`Cmd+←` / `Cmd+→` / `Cmd+Backspace`); on
Windows and Linux all four **Arrows**. It only fills actions that are unbound and keys that no
binding already uses — a binding you set keeps its key — and the keys work at once.

**Minimal — just get into the zoom and back**

The two that matter most: without one of these, every "needs a zoomed cell" action is out of
reach until you click **Expand**.

```json
{ "keymap": { "zoom-toggle": "F8", "next-attention": "F9" } }
```

**tmux-flavoured** — if `Ctrl`+`B` is already in your fingers, note that binding it here takes it
away from tmux itself. These use `Alt` instead, which tmux leaves alone.

```json
{
  "keymap": {
    "zoom-toggle": "Alt+z",
    "zoom-next": "Alt+n",
    "zoom-prev": "Alt+p",
    "next-attention": "Alt+a",
    "terminal-new": "Alt+c",
    "terminal-close": "Alt+x"
  }
}
```

{: .warning }
> On **macOS** `Alt`+letter does not work — `Option` types an alternate character, so the letter
> never arrives (see [above](#macos-keys)). Mac users want the arrows version below — **its up/down
> pair**, for the reason given there.

**iTerm2-flavoured** — closest to `Cmd`+`D` splitting a pane. `terminal-new-adjacent` starts a
shell in the current terminal's directory with no form in between, which is the nearest thing the
grid has to a split. Bind `terminal-new-here` instead if you would rather pick the agent first.

```json
{
  "keymap": {
    "zoom-toggle": "Cmd+Enter",
    "zoom-next": "Cmd+]",
    "zoom-prev": "Cmd+[",
    "next-attention": "Cmd+Shift+a",
    "terminal-new-adjacent": "Cmd+d"
  }
}
```

{: .note }
> `Cmd`+`W` is **not** here on purpose — the browser reserves it, so a close binding cannot use it.
> `Cmd`+`Shift`+`W` works if you want one — write it `"Cmd+Shift+w"`, lowercase, [for the reason
> below](#macos-keys).

**Arrow keys — the safest cross-platform set.** Arrows are unaffected by the macOS `Option`
problem and are not browser-reserved.

```json
{
  "keymap": {
    "zoom-toggle": "Alt+ArrowUp",
    "zoom-next": "Alt+ArrowRight",
    "zoom-prev": "Alt+ArrowLeft",
    "next-attention": "Alt+ArrowDown",
    "terminal-new-adjacent": "Alt+Shift+ArrowRight"
  }
}
```

{: .warning }
> **On macOS, take the up/down pair only.** `Option`+`Left` and `Option`+`Right` usually move by
> word inside a Mac terminal, and a bound action is claimed in the capture phase **before** the
> terminal sees the key — so binding `zoom-next` / `zoom-prev` to them takes word motion away.
> `Alt+ArrowUp` and `Alt+ArrowDown` are enough on their own, because `zoom-toggle` and
> `next-attention` are the two that work without something already enlarged.
>
> ```json
> { "keymap": { "zoom-toggle": "Alt+ArrowUp", "next-attention": "Alt+ArrowDown" } }
> ```

**Supervising many agents** — one key, pressed repeatedly, to walk everything that wants you:
awaiting input first, then finished-and-unreviewed, then idle, skipping whatever is mid-turn.

```json
{ "keymap": { "next-attention": "F9", "zoom-toggle": "F8" } }
```

### Two-key sequences {#keymap-sequence}

A binding can be **two keystrokes separated by a space** — press the first, then the second, like
tmux's prefix or Emacs's `C-x b`. One first key can lead to several actions, which leaves room for
far more shortcuts than there are free single keys.

```json
{
  "keymap": {
    "files-find": "Cmd+k p",
    "files-search": "Cmd+k f",
    "zoom-toggle": "Cmd+k z"
  }
}
```

- **After the first key, a small box in the bottom-right corner lists what can follow it.** Press
  one of those keys to run the action. **`Esc`**, any other key, or **three seconds** without a
  key ends the wait and runs nothing.
- **Neither key reaches the terminal** — the first key, the key after it, and the key that ended the
  wait. `Shift` and the other modifiers pressed on their own do not end it, so a second key such as
  `Shift+p` works.
- **Two keys at most.** `copy`, `paste` and `send` take a **single** keystroke only: they are
  decided inside the terminal, which cannot wait for a second key. Writing one as a sequence stops
  the server from starting, naming the entry. A bare `Esc` cannot be a second key either — it always
  cancels, so the startup check warns if a sequence ends in it.
- **Give a sequence a first key nothing else uses.** A key bound on its own — as an action, `copy`,
  `paste` or a `send` — takes the key whenever it acts, so a sequence sharing it may never start. The
  startup check warns and names every binding on that key.
- **Choose a first key the browser lets through**, and one you do not need inside the terminal. On a
  Mac a `Cmd` combination is a good fit (write the letter lowercase, [as explained below](#macos-keys)): the
  terminal does not use `Cmd`. `Ctrl`+`K` is **kill-to-end-of-line** in most shells, and some
  browsers use it for their search box. Check the first key with the console snippet at the end of
  [On a Mac, watch out](#macos-keys) before relying on it.

### Sending keys to the terminal (`send`) {#keymap-send}

The actions above drive MulmoTerminal. `send` does the opposite: it puts **bytes straight into the
terminal**, so a key your shell or agent already understands can be reached from a key your keyboard
actually has. The request that added it was `Cmd`+`→` for **end of line** on a Mac.

```json
{
  "keymap": {
    "send": [
      { "key": "Cmd+ArrowRight", "bytes": "\u0005" },
      { "key": "Cmd+ArrowLeft",  "bytes": "\u0001" }
    ]
  }
}
```

`\u0005` is `Ctrl`+`E` (end of line) and `\u0001` is `Ctrl`+`A` (start of line) — both understood by
`readline`, by Claude Code's input, and by codex. Write control characters the way JSON writes them,
`\uXXXX`; nothing re-interprets the value, it reaches the program exactly as given.

A **list**, not one binding per action like everything else on this page, because each entry carries
its own payload — one `send` field could only ever name one key.

| Want | `bytes` | Is |
|---|---|---|
| Start / end of line | `\u0001` / `\u0005` | `Ctrl`+`A` / `Ctrl`+`E` |
| Back / forward one word | `\u001bb` / `\u001bf` | `Alt`+`B` / `Alt`+`F` |
| Delete to end of line | `\u000b` | `Ctrl`+`K` |
| Escape (leave a TUI mode) | `\u001b` | `Esc` |

The bytes go to the terminal **the key was pressed in** — the one your cursor is in, not "the
enlarged one".

{: .warning }
> **An action beats a `send` on the same keystroke — with one exception.** They are not decided in
> the same place: most app actions are claimed before the terminal ever sees the key, and `paste` is
> claimed inside the terminal ahead of `send`, so the `send` silently never fires. **`copy` is the
> exception** — it acts only while something is selected, so with no selection the key falls
> through and the `send` fires after all.
> MulmoTerminal **warns** at startup naming both, though the message always names the action as the
> winner; read it as "these two collide". An empty `"bytes"` is refused outright — it would
> take the key away from the terminal and put nothing back.

Bound entries are listed in **Settings → Keyboard shortcuts** alongside the actions, written in the
caret notation a terminal uses (`^E`), so you can see what a key will send without decoding
`\uXXXX`. That is the **display** only — what you write in `bytes` is always the escape
(`"\u0005"`), never the caret text. With none bound the section still carries one **Send keys to the terminal — Not set**
row, so the mechanism is visible before you have used it.

![Settings → Keyboard shortcuts with nothing bound: every action marked Not set, and a Send keys to the terminal row carrying the send tag](../images/config-keymap-send-empty-en.png)

### Binding syntax

`Modifier+Modifier+Key`. The key is matched against the browser's `KeyboardEvent.key` value.

- **Modifiers**: `Shift`, `Ctrl` (`Control`), `Alt` (`Option`), `Cmd` (`Command`, `Meta`). Case-insensitive.
- **Key**: exactly as the browser reports it — `PageDown`, `Home`, `F5`, `ArrowUp`, `a`. Printable letters
  are **case-sensitive** (`A` implies Shift is held).
- **Modifiers match exactly.** Binding `PageDown` does *not* fire for `Shift+PageDown`; that keystroke stays
  with the terminal. This is how you keep `Shift`+`Page Up`/`Page Down` for xterm's scrollback.
- A malformed binding (unknown modifier, a lone `Shift`, a trailing `+`) makes MulmoTerminal **refuse to
  start**, printing the offending line. A silently-ignored typo is indistinguishable from "the shortcut just
  doesn't work", which would send you hunting in the app for a one-character problem in a file.
- **Two actions on the same keystroke** only ever fires the first, so MulmoTerminal **warns** at startup
  naming both. Comparison is on the parsed keystroke, so `Shift+PageUp` and `shift+PageUp` count as the same.
- An IME composition always passes through, so Japanese/CJK candidate selection is never intercepted.
- **On a Mac, function keys, `Option`+letter and `Cmd`+letter need care** — see [below](#macos-keys) before picking any of them.

### Combinations that cannot be bound {#combinations-that-cannot-be-bound}

MulmoTerminal runs in a browser tab, and some keys never reach a web page in a form it can suppress.

| Combination | Why |
|---|---|
| `Cmd`/`Ctrl`+`W`, `Cmd`/`Ctrl`+`T`, `Cmd`/`Ctrl`+`N`, `Cmd`/`Ctrl`+`Shift`+`T` | **Reserved by the browser** (close/new tab, new window). A page cannot intercept them — binding one simply does nothing, except in [focus mode](#keymap) in Chrome, Edge or Arc, which locks these keys for the page while it is on. It is the platform's tab key that is kept: **Cmd** on macOS (where `Ctrl`+`w`/`t`/`n` reach the page and work — written lowercase, like any letter without `Shift`) and **Ctrl** on Windows and Linux. The server warns at startup, naming the platform, and Settings → Keyboard shortcuts marks the row *never fires* and lists the keys for the browser you are in. Use a key the browser lets through instead — a two-key binding such as `"Cmd+k w"` on a Mac, `"Ctrl+Alt+k w"` elsewhere (lowercase — a browser reports the letter unshifted; on Windows `Cmd` is the Windows key, and plain `Ctrl+K` is the shell's kill-line) |
| `Ctrl`+`Cmd`+`D` and similar on macOS | The **OS** may consume it first (this one opens Dictionary), so it may never reach the browser at all. Depends on your system settings |
| `Ctrl`+`C` / `Ctrl`+`D` / `Ctrl`+`B` etc. | These *can* be bound, but they are what the shell, `readline` and `tmux` use. Binding one takes it away from the terminal — allowed, but rarely what you want |

### On a Mac, watch out for the function keys {#macos-keys}

**`F1`–`F12` do not reach the browser by default.** Apple documents that ["by default, keyboard
function keys are set up to control system features"](https://support.apple.com/guide/mac-help/use-keyboard-function-keys-mchlp2596/mac)
— brightness, volume and so on. While that is in effect, pressing `F2` never delivers a keydown to
the page at all, so a binding on it looks completely dead and nothing in MulmoTerminal can observe
it. Two ways out, both from Apple's guide:

- Hold **`Fn`** (or the **Globe** key) while pressing the key. A binding of `"F2"` matches that —
  `Fn` is not a modifier the browser reports, so it needs no spelling in the binding. *(Verified on
  macOS: `Fn`+`F2` fires a binding written as `"F2"`.)*
- Or turn the default off: **System Settings → Keyboard → Keyboard Shortcuts → Function Keys →
  "Use F1, F2, etc. keys as standard function keys"**. The bare key then works, and `Fn` gives you
  the system feature instead. (Apple's [step-by-step article](https://support.apple.com/en-us/102439)
  covers older macOS versions, where the setting sits in System Preferences → Keyboard.)

Which system feature each key controls depends on the keyboard and macOS version, and Apple
publishes no fixed per-key table — so if one key stays dead after the change, assume the system
still owns it and pick another. The console check below tells you which case you are in.

**`Option`+letter is a poor choice on macOS.** Bindings are matched against `KeyboardEvent.key`,
which per [MDN](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/key) reports *the
character the keystroke would actually input*, after the modifiers and keyboard layout are applied
— and it is the literal string `"Dead"` for a dead key. Since macOS uses `Option` to type alternate
characters and accents, `Option`+letter generally arrives as that character rather than the letter,
so a binding like `"Alt+n"` will not match. Prefer `Option` with a **non-printing** key
(`Alt+ArrowDown`, `Alt+PageUp`), which is unaffected. Check your own layout with the snippet below
before committing to one.

**With `Cmd`, write the letter in lowercase.** Hold Cmd on a Mac and the browser reports the
**unshifted** character: pressing `Cmd`+`Shift`+`P` arrives as `"p"`, not `"P"`. Since bindings are
case-sensitive, `"Cmd+Shift+P"` then waits for a keystroke that never comes, while `"Cmd+Shift+p"`
fires on exactly the keys you pressed. This is [a long-standing browser deviation from the
spec](https://github.com/w3c/uievents/issues/169) — Safari and Chrome both do it — not something
MulmoTerminal can see from the key alone, so it **warns at startup** naming the entry and the
lowercase spelling, and starts anyway. The deviation is macOS's, so a browser that follows the spec
reports `"P"` and the same binding is right there and dead here — if you reach the same server from a
Mac **and** from Windows or Linux, bind a **non-printing** key such as `Cmd+Shift+ArrowUp` instead of
a letter.

{: .note }
> Not sure what a key actually sends? Paste this in the browser devtools console and press it. **If
> nothing is logged, the OS or the keyboard took it before the page** — no binding can help. If it
> logs something other than what you wrote in `keymap`, bind what it actually reports.
>
> ```js
> addEventListener("keydown", e => console.log(e.key, e.code, {shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey}), true);
> ```
{: .note }
> An **unknown action name only warns** and the app still starts — that is what a config written for a newer
> MulmoTerminal looks like, and going back to an older version must not stop it from starting.

## Confetti (`confetti`) {#confetti}

A celebration over the whole page. Two ways to start one, and the first needs no setting:

- **By hand** — bind the `confetti` action to a key (see [Keyboard shortcuts](#keymap)), or pick **Throw confetti** in the command palette.
- **By itself** — tick the events that should set one off in **Settings → Theme → Confetti**, or name them in `confetti.events`. None do until you say so. The same box has a tick for each style and a **Try it** button.

```json
{
  "confetti": {
    "styles": ["sakura", "fireworks", "cracker"],
    "events": ["pr-merged"]
  }
}
```

| Key | Values |
|---|---|
| `styles` | Which kinds may fall; each celebration mixes three picked at random from the list (all of them if it has three or fewer). `cracker` (party poppers from the bottom corners), `fireworks`, `sakura` (cherry petals), `rain` (paper confetti falling), `balloons`. Absent or empty means all five. |
| `events` | `pr-merged` (a pull request this session watched turn merged), `turn-finished` (an agent finished a turn), `command-done` (a Run command exited 0). Absent or empty means none. The same event within a few seconds is one celebration. |

The ticks save as you click, with no restart. After editing the file by hand, press **Reload config file** in Settings. If your OS asks for reduced motion, there is no confetti at all.

There is one more way, and it is not in any menu: **up up down down left right left right b a**, pressed while no terminal or text field has the focus.

## Roster rows too long or too short (`cockpitLines`) {#cockpit-lines}

Enlarge a terminal and the others line up beside it as a **roster**, three lines each: **summary**
(what that session is doing now), **prompt**, and **reply**. Each is clamped so a long roster still
fits on screen.

That clamp is a trade, not a bug: more lines each means fewer sessions visible at once. A summary
written as a full sentence is the one that gets cut mid-thought — so the summary is usually the one
worth raising.

```json
{ "cockpitLines": { "summary": 6, "prompt": 2, "response": 3 } }
```

Or use the three steppers in **Settings → Waiting rows**.

| Field | Clamps | Default |
|---|---|---|
| `summary` | What the session is doing now | `2` |
| `prompt` | The prompt you sent | `2` |
| `response` | The agent's reply | `3` |

- Each field is a whole number in **1–20**. A number outside that range is **clamped** into it, and
  a fractional one is **rounded** — you get the direction you asked for rather than a silent reset.
- Non-numeric falls back to **that field's** default — one typo doesn't discard the other two.
- Omit `cockpitLines` entirely and the defaults above apply.
- **Hovering a line shows the full text**, whatever the clamp — raising it saves a hover, it isn't
  the only way to read a long summary.
- Takes effect after a **tab reload**.

{: .note }
> This is a **global** setting, not a per-directory one. The roster mixes sessions from every
> directory, so a per-directory value would leave neighbouring rows disagreeing about their height.

### Compact rows: the header and the session name only {#cockpit-compact}

If you read the roster only to tell sessions apart and see which one is waiting, the lines are in
the way. Turn on **Compact rows** in **Settings → Waiting rows**, or set `cockpitCompact`:

```json
{ "cockpitCompact": true }
```

Each row then keeps its header (status, directory, agent) and **one line naming the session**:
your memo, else the session's title, else your last prompt — the same name the cell's own header
shows. The line counts above have nothing to clamp and their steppers are greyed out; they come back
when you turn it off. Anything that is not a boolean is the default, off.

### Idle rows on one line {#cockpit-idle-one-line}

With many sessions open, idle rows take as much room as busy ones. Turn on **Shrink idle rows to one
line** in **Settings → Waiting rows**, or set `cockpitIdleOneLine`:

```json
{ "cockpitIdleOneLine": true }
```

A row marked **idle** is then its header bar alone, with the session's name where the directory was.
The bar keeps the directory's colour and icon, and pointing at the row,
or moving to it with the keyboard, shows the path and more of the name.
A row that is working, waiting on you or done keeps its lines, and an idle row gets them back as soon
as its session starts working. It works with or without **Compact rows**, and the default is off.

### One burner per project {#cockpit-stove}

While sessions of two or more projects are open, the roster has a **stove** above its rows: one burner per
project. It stays in place while the rows scroll.

- **Click its heading** to fold it to one line, and again to open it. The heading keeps the number of projects waiting
  for you, and the browser remembers which way you left it.
- The flame is that of the project's **hottest** session. When none is working, a dot shows the project's status.
- The **number** after the name is how many sessions the project has open, over all its clones and worktrees. One
  session has no number.
- An **amber outline** means a session of the project is waiting for you.
- **Click a burner** to enlarge the session waiting for you, else the one with the strongest flame. Click again for
  the next one when several are equal.

A project is a repository on a git host: its clones and worktrees share one burner. A repository with no such
remote is a project per clone, with its worktrees. A directory outside git is its own project, and so is a
directory on a remote machine. The folded roster has no stove.

To hide it, turn off **Show one burner per project above the rows** in **Settings → Waiting rows**, or set:

```json
{ "cockpitStove": false }
```

## A favourite you open all day (`toolbarPins`) {#toolbar-pins}

Pinning a collection or a feed (the star in **Collections**) puts it in the row at the top of the
Collections overlay. That row is only visible **once the overlay is open**, so opening a pinned
thing costs two presses: Collections, then the icon.

Promote a few of those pins and they get a button in the **toolbar itself**, beside **Grid** and
**Collections** — one press, from wherever you are.

![The toolbar with three promoted pins — Work log, ToDo and Weather — in their own group between the Grid / Collections pair and the grid's own controls](../images/config-toolbar-pins.png)

```json
{ "toolbarPins": ["collection:works", "collection:todos", "feed:news"] }
```

Or tick them in **Settings → Toolbar pins**, which lists what you have pinned.

![Settings → Toolbar pins — the five pinned entries as a checklist, the first three ticked](../images/config-toolbar-pins-settings-en.png)

| | |
|---|---|
| Entry | `"<kind>:<slug>"` — kind is `collection` or `feed`, slug is the one in the address (`/collections/works`) |
| Order | The array's order, left to right |
| How many | **Five** buttons. The file itself may hold more — see the last bullet below |
| Default | **Empty** — the toolbar is exactly as it was |

- **It promotes; it does not pin.** An entry has to be pinned already: the button's name and icon
  are read from the pin, so renaming the collection renames the button, and nothing here can go
  stale. A key whose pin has been removed simply draws nothing — re-pin it and the button is back.
- **Removing a pin in MulmoClaude does not take the button away at once.** This app reads the
  shared pinned list once when the page loads, and again whenever you open **Settings → Toolbar
  pins**; until one of those happens, the button is still there (and still works — unpinning does
  not delete the collection).
- A promoted entry whose pin is gone does **not** hold one of the five slots, and it stays in the
  file. Pin it again and the button comes back where it was, with no second trip to Settings (again
  once the list is re-read).
- The pinned row at the top of the Collections overlay is unchanged, and still lists **all** of
  them. This is a second, shorter list on top of it.
- Five is the cap because the toolbar already carries the view switch, the grid's own controls, the
  status tally and two gauges. Past a handful they push that row into a horizontal scroll, which is
  the very two-step this removes.
- The pins themselves live in `<workspace>/config/shortcuts.json`, which MulmoTerminal **shares
  with MulmoClaude**; `toolbarPins` is MulmoTerminal's own and names only which of them to promote.

## Seeing several folders in one session (`addDirs`) {#add-dirs}

To have an agent work across more than one directory — a repo plus the shared library next to
it — list the extra folders. They are passed to Claude Code as `--add-dir` for every session started
in this directory:

```json
{
  "addDirs": ["../shared-lib", "/Users/me/notes"]
}
```

- Relative entries resolve against **the directory holding this file**, so `"../shared-lib"`
  means the sibling of the project — not of wherever the session happens to run (a git worktree
  runs from `~/.mulmoterminal/worktrees/`).
- A path that does not exist is **dropped when the config is read**, rather than passed to the
  agent — otherwise the flag looks applied while the agent sees nothing. Up to 16 entries.
- Listing the project itself does nothing: it is already the session's working directory.
- **Claude only.** codex has no equivalent flag and ignores the key.

Take effect on the next session in that directory.

## A port and a database name per worktree (`worktreeEnv`) {#worktree-env}

A worktree isolates your **files**. It does not isolate a **port**. Start `yarn dev` in one
worktree and `yarn dev` in another and the second one dies on 3000 — and five worktrees pointed at
one local database means the one that runs a migration breaks the other four.

Declare what each working tree needs its own of, and MulmoTerminal reserves a distinct value per
tree and exports it into that tree's terminals:

```json
{
  "worktreeEnv": {
    "PORT": { "kind": "port", "base": 3000 },
    "API_PORT": { "kind": "port", "base": 4000 },
    "DB_NAME": { "kind": "slug", "prefix": "myapp_" }
  }
}
```

Where the project's own checkout reserves first — the usual case, since it is the directory you
opened before cutting anything from it — it takes the `base` it declared and its worktrees the
numbers above it:

| Directory | `PORT` | `DB_NAME` |
|---|---|---|
| `~/src/myapp` (the checkout) | `3000` | `myapp_myapp` |
| `…/worktrees/myapp-a1b2c3d4/fix-login` | `3010` | `myapp_fix_login` |
| `…/worktrees/myapp-a1b2c3d4/add-search` | `3020` | `myapp_add_search` |

`base` itself goes to whichever directory reserves first. A **second clone of the same repo**
declares the same `base`, so it takes the next free slot instead (3010), and the two clones no
longer fight over 3000.

- **`kind: "port"`** — a free TCP port, `base` + a multiple of **10**. The stride is ten and not
  one because a dev server that finds its port taken commonly moves to the next one (vite does
  this by default); at a stride of one that fallback would land on the neighbouring worktree's
  port.
- **`kind: "slug"`** — a name derived from the worktree's task (or the folder's own name), behind
  the `prefix` you give. Lowercase, `[a-z0-9_]`, cut to 63 characters — usable as a Postgres
  database or schema name, a SQLite filename, a container name.
- MulmoTerminal **does not create the database.** It hands you a name nothing else is using;
  what your `migrate` script does with it is yours.
- Variable names are yours: `PORT`, `VITE_PORT`, `NEXT_PUBLIC_PORT`, anything a shell can export.
  Up to 16 of them.

### The numbers do not move {#worktree-env-stable}

A value is **reserved once and then kept**, in `~/.mulmoterminal/worktree-env.jsonl`. Reopen the
cell, restart the server, reboot — the same tree gets the same number, for as long as the
declaration it was made against is unchanged.

It has to stay fixed: if the port were checked again on every launch, the tree's own running dev
server would make it look taken and the number would move. Whether a port is free is checked only
once, when it is first handed out, so a port something else on your machine already holds is
skipped. Two MulmoTerminal servers side by side never end up sharing a value.

The reservation is given up when the worktree is **removed** (Close → delete), and a reservation
whose directory is simply gone stops holding its value. **Editing the declaration also frees it**:
change `base` and the next session re-allocates, rename or drop a variable and the value it held
goes back into circulation for the other trees.

### Where to see what this tree got {#worktree-env-chip}

On the cell header, as an `env` chip: `:3010`. **Click a port and the dev server opens** in a new
tab. Hover for the variable name.

On **every** cell in that directory — an agent cell, a Shell, a launch command, a Run command. The
launcher cell matters most: it is the one running `yarn dev`, so it is the one whose number you
want to read.

It is one of the default chips, and it renders nothing at all in a project that declares no
`worktreeEnv` — so there is nothing to switch on, and nothing to see if you do not use this. To
place it deliberately, name it in [`chips`](#header): `"chips": ["git", "env", "ctx"]`.

### Notes

- Values reach **every terminal** in the directory — a Claude cell, a Codex cell, a Shell, a
  launch command, a Run-menu command. Whatever runs `yarn dev` gets the port.
- They are set **on top of** the inherited environment, and a variable MulmoTerminal needs for
  itself wins over a declaration of the same name.
- Declaring nothing changes nothing: without `worktreeEnv` no value is reserved and no variable
  is set. Removing the key from a directory releases what it had reserved.
- Take effect on the **next session** in that directory.

## Running on another model (providers) {#providers}

Claude Code can talk to any Anthropic-compatible backend. The backend goes in `providers` in
`config.json`, the **key in the server's environment** (never in a config file), and the default model
in a project's `.mulmoterminal.json` — with a per-session override at launch.

**Settings → Models and backends** adds and removes a backend without editing the file: a name, the
base URL, the name of the environment variable holding the key, the model ids and the output budget.
It refuses a base URL ending in `/v1` and anything that looks like a key where the variable's name
belongs.

```json
{
  "providers": [
    { "id": "openrouter", "label": "OpenRouter", "baseUrl": "https://openrouter.ai/api", "tokenEnv": "OPENROUTER_API_KEY", "maxOutputTokens": 16000 }
  ]
}
```

Note that `baseUrl` must not end in `/v1`, and `tokenEnv` is the **name** of a variable, not the key.

→ **Full walkthrough, the measured model list, how to add your own models, and troubleshooting:
[Using another model via OpenRouter](providers.html).**

## Your own way of starting Claude Code (`customAgents`) {#custom-agents}

*A provider is a backend you reach over HTTP. This is the other case: the model is reached by
**running a command**.*

`ollama launch claude --model nemotron-3-ultra:cloud --` starts Claude Code against a local model.
You could put that in a launcher chip — but then it is just a command in a terminal: no resumable
transcript, no cost or context, no "waiting for you", no GUI tools. A **custom agent** runs the same
command line and hands it **Claude Code's own arguments**, so the cell is a real session.

It appears in the **Agent Picker** — the toggle at the top of an empty cell — beside Claude, Codex,
Antigravity, Grok, Muse, Copilot, Cursor and Shell.

```json
{
  "customAgents": [
    {
      "id": "nemotron",
      "label": "Nemotron",
      "agent": "claude",
      "command": "ollama launch claude --model nemotron-3-ultra:cloud --"
    }
  ]
}
```

| Key | What it is | Limit |
|---|---|---|
| `id` | A short name identifying the entry internally, so changing it later makes a **different** agent — rename the label instead | `^[a-z0-9][a-z0-9_-]{0,31}$` — lowercase letters, digits, `-` and `_`, up to 32 chars, not starting with `-`/`_`. Cannot be the name of a built-in agent — `claude`, `codex`, `antigravity`, `grok`, `muse`, `copilot`, `cursor` or `shell` |
| `label` | The button's text | 24 characters |
| `agent` | Which agent this launches **as**, i.e. whose arguments get appended | `"claude"` — the only value today, and **required** |
| `command` | The command line to run, with Claude Code's arguments appended to it | 500 characters |

The two kinds of limit fail differently, and neither says anything on screen:

- A bad `id` or `agent`, a blank `label` or `command`, or a duplicate `id` **drops the whole
  entry** — no button appears.
- An over-long `label` or `command` is **truncated** to the limit above, not dropped. A truncated
  command is the worse of the two: it still runs, as a different command.

Up to 8 entries; the 9th onwards are ignored. **Settings → Models and backends** adds and removes
them without editing the file: a name and the command (the id comes from the name, and `agent` is
`"claude"`). After editing the file by hand, press **Reload config file** in Settings.

The picker decides what a **new** session starts as. Continuing one under *OR RESUME HERE* keeps
the agent that session began on, whatever the picker happens to show — the same rule the
provider/model choice follows. Which agent each session started on is remembered on disk, so it
survives closing the cell, exiting the session, and restarting the server.

### Where your command ends and Claude Code's begins

What actually runs is your command with Claude Code's entire argv after it:

```
ollama launch claude --model nemotron-3-ultra:cloud -- \
  --session-id <uuid> --settings <hooks> --permission-mode … --mcp-config … --allowedTools …
```

So your command has to **stop taking arguments** where Claude Code's begin — that is what the
trailing `--` is doing above: `ollama` consumes `--model nemotron-3-ultra:cloud`, and everything
after `--` is passed through untouched.

Two things that follow from this:

- **The two `--model`s do not collide.** The one you wrote is before the `--` and belongs to
  `ollama`; the launch form's MODEL choice arrives after it and belongs to Claude Code.
- **A command that swallows what follows breaks the session quietly.** Without `--session-id` it
  cannot be resumed, without `--settings` the cell never shows working / waiting, without
  `--mcp-config` there are no GUI tools. If a custom agent's cell starts but stays grey, this is
  why.

Your command runs **as written, not through a shell**: quotes are honoured, but `$HOME`, `~`, pipes
and `&&` are not expanded. If you want shell syntax, you want a launch command (a chip) instead.

### If the button doesn't appear

The entry was rejected on load, and a rejected entry is simply absent — it looks exactly like never
having saved the file. In order of likelihood:

1. **No `agent: "claude"`.** It is required: nothing in your command line says which CLI is on the
   other side of the `--`, so MulmoTerminal will not guess.
2. **The `id` is not a valid name** — an uppercase letter, a space, or the name of a built-in agent
   (`claude`, `codex`, `antigravity`, `grok`, `muse`, `copilot`, `cursor`, `shell`).
3. **The file wasn't reloaded.** Press **Reload config file** in Settings, or restart the server.

To check what was accepted, look at **Settings → Models and backends**: an entry in the file that
is missing from the list there was dropped.

### Not the same as a launch command

|  | Custom agent (Agent Picker) | Launch command (chip) |
|---|---|---|
| Runs | your command **+ Claude Code's arguments** | your command, exactly as written |
| The cell is | a real agent session — resume, cost, context, waiting status | a plain terminal |
| GUI tools | yes, like any Claude cell | only if your own command asks for them |
| Shell syntax (`$VAR`, pipes) | no | yes |

→ `/mulmoterminal-model` writes this for you, and knows the traps above.

## A second subscription per cell (`accounts`) {#accounts}

> **Beta.** Checked by automated tests, not yet by real use. The step-by-step setup, including the
> first login and a gauge that says `n/a`, is in [Several subscriptions side by side](accounts.html).

*For someone with more than one Claude Code or Codex subscription who wants cells on each — say six
cells, two of them on the work subscription.*

Claude Code keeps its login, transcripts and settings in one directory, and so does Codex. An
**account** names a second such directory. A new cell can be started on it, and that cell then runs
on that login while the cell beside it runs on yours.

```json
{
  "accounts": [
    { "id": "work", "label": "Work", "agent": "claude", "home": "~/.claude-work" },
    { "id": "personal", "label": "Personal", "agent": "codex", "home": "~/.codex-personal" }
  ]
}
```

| Key | What it is | Limit |
|---|---|---|
| `id` | A short name identifying the account internally. Sessions are remembered by it, so changing it later makes a **different** account — rename the label instead | `^[a-z0-9][a-z0-9_-]{0,31}$` |
| `label` | What the launch form and the cell show | 24 characters |
| `agent` | `"claude"` or `"codex"` | **required** |
| `home` | The config directory: absolute, or starting with `~/`. Claude Code is started with `CLAUDE_CONFIG_DIR`, Codex with `CODEX_HOME`, set to it | a relative path drops the entry |

Up to 8 entries. **Settings → Models and backends** adds and removes them under *Second
subscriptions* (a name, the CLI, the directory). After editing the file by hand, restart the server,
then reload the tab.

### Starting a cell on an account

The launch form of an empty cell gains an **ACCOUNT** select under the model, once the picked agent
has an account: **Default login**, then each of yours. A custom agent that runs Claude Code is
offered Claude's accounts. The cell's header then shows the account's name.

If the account's directory is new, its first cell starts in an **empty** config directory, so Claude
Code asks you to log in there (`/login`). A directory you already used keeps its login and settings. That login stays in that directory from then on. Your settings, your own MCP
servers and the per-project trust answers belong to the default login, so they start empty too. What
MulmoTerminal provides follows the account: the bundled `mulmoterminal-*` skills are installed into
its directory, and a cell on it gets the directory's GUI tools (the launcher's switches) just as a cell
on the default login does.

### What stays with a session

- **A session stays on the account it was started on.** Continuing it under *OR RESUME HERE*, after
  a restart or months later, runs it on that account whatever the select says. Its transcript is in
  that account's directory.
- **The resume list shows every account's sessions**, each named with its account.
- **The toolbar shows each account's usage** (5h / 7d) beside the default login's, named with the
  account. A Claude account is measured the same way the default is: by a short hidden session run
  on that login, so it also costs that subscription a tiny query, and it needs the login to exist
  first. A Codex account is read from its own session files, at no cost.
- An account pointed at `~/.claude` (or `~/.codex`) itself is treated as the default login: its
  cells run on your usual login, and it has no gauge of its own.
- Do not put the variable in a custom agent's `command` or a provider's `env` instead: MulmoTerminal
  would then look in the default directory while the session writes elsewhere, and the session list,
  resume, cost and history would all come back empty.

→ `/mulmoterminal-model` writes this for you.

## Which clone made this PR (`prWorkdirFooter`) {#pr-workdir-footer}

If you keep several checkouts of the same repo side by side — `myrepo`, `myrepo2`, `myrepo3` —
a PR on GitHub says nothing about which one it came from. From a cell you can reach its PR; the
other direction is a guess.

So a PR created with **Open PR** ends its body with the name of the clone the work happened in:

```
work in myrepo3
```

That is the directory name of the **main checkout**, not of the worktree — MulmoTerminal runs
each task in a worktree under `~/.mulmoterminal/worktrees/`, and the worktree's own name is just
the branch, which the PR already shows.

**On by default.** To turn it off, in `~/.mulmoterminal/config.json`:

```json
{
  "prWorkdirFooter": false
}
```

Or use the checkbox in **Settings → GitHub and GitLab**. The next PR you create honours it either
way — **no restart needed**: it is read from the file each time a PR is created, so a second
MulmoTerminal running beside this one sees your change too.

Notes:

- Only PRs **this app creates** get the line. Pressing Open PR again on a branch that already
  has a PR just opens it — the line is never appended twice.
- Editing the PR body on GitHub afterwards is fine; nothing rewrites it later.
- If the line can't be added (no `gh`, a network error), the PR is still created and opened —
  you just don't get the line.

## Turning off the closing summary (`appendSystemPrompt`) {#append-system-prompt}

MulmoTerminal adds an instruction to every Claude session it starts (`--append-system-prompt`):
**end a reply with a short summary** of **what was asked, what was achieved, and what was not**,
under a `---` rule.

The grid is the reason. Come back to a cell after a while and, without the summary, what you
asked for and what came of it are only recoverable by scrolling back through the session.

**On by default.** To turn it off, in `~/.mulmoterminal/config.json`:

```json
{
  "appendSystemPrompt": false
}
```

Or use the checkbox in **Settings → Sessions and background tasks**.

It applies to **sessions started from then on**. No server restart is needed, but **sessions
already running keep it** — the instruction is handed over once, at spawn. To see the change,
close a cell and open it again.

To decide it per project, put it in that directory's `.mulmoterminal.json`. **The directory's
answer wins** over the global one.

```json
{
  "appendSystemPrompt": false
}
```

Notes:

- **Nothing in MulmoTerminal stops working without it.** No part of the app reads what the
  summary says; the "last reply" shown in the roster and in push notifications is simply the raw
  tail of the reply rather than a summary.
- It is a **separate setting** from [Which clone made this PR](#pr-workdir-footer)
  (`prWorkdirFooter`). Both ride on the same `--append-system-prompt`, and turning one off
  leaves the other in place.
- The value is `true` / `false` only — **there is no way to substitute your own wording yet**.

## Telling the issue you are on it (`issueWorkComments`) {#issue-work-comments}

The `work` chip tells **you** which cell is on which issue. This tells **the issue** — so the
person who filed it, and anyone else with a checkout, can see it is being worked on.

```json
{ "issueWorkComments": true }
```

Or tick it in **Settings → GitHub and GitLab**.

With it on, a cell leaves **one comment per issue** and keeps it up to date. Starting the work
posts it:

```
Working on this in `1234-fix-login`.

- started — 2026-08-04 14:20 UTC

posted by MulmoTerminal
```

Opening the PR and merging it **edit that same comment** rather than adding new ones:

```
Merged in #1240. Work done in `1234-fix-login`.

- started — 2026-08-04 14:20 UTC
- PR #1240 — 2026-08-04 15:05 UTC
- merged in #1240 — 2026-08-04 16:40 UTC

posted by MulmoTerminal
```

- **Three milestones, and no more.** Starting, the pull request, the merge. CI going red and green
  again is on the PR already, and it flaps — an issue that reported every turn would stop being
  readable.
- The directory is the **folder name only** — never the path above it. It answers "which of my
  clones", and these land on public issues. With one worktree per issue it is also what tells two
  terminals — or two people — that the work is already taken.
- The **times are UTC**, and they are the point of the list: a claim posted three weeks ago and
  never updated reads differently from one that moved this morning.
- The comment **says it came from MulmoTerminal**. These land on issues other people filed, and a
  reader should not have to guess what is claiming theirs.
- On merge it also **closes the issue if it is still open**. A PR whose body says `Fixes #966`
  has already been closed by GitHub, so usually there is nothing to do.
- **Once each.** Several open tabs or a reload never post the same milestone twice. Work the same
  issue from a second clone and you get a second comment, which is the honest answer.
- Only the milestones this cell **watched happen** are listed. Reloading onto a branch whose PR
  opened last month adds no line for it — this side would only know when it noticed, not when it
  happened.
- Editing a comment sends **no notification**, on purpose: the first line is news, the rest is
  status.
- **It needs write access**, not just a login. Commenting on an issue is a write, so a `gh` set up
  for reading only cannot do it — and neither can an account without write access to that
  repository.
- When it cannot write, **the cell says why**: a small `issue not updated` notice appears next to
  the work chip, naming the fix (install `gh`, `gh auth login`, or write access). Dismiss it and no
  cell reports that same cause again until you reload. The work itself is never affected — the
  comment is simply skipped, and the next milestone tries again.
- Needs `gh` installed and logged in (`glab` for GitLab). Without it, nothing is written and
  nothing breaks.

**Off by default**, because it writes to GitHub on your behalf — often on an issue somebody else
filed. Turn it on per machine, not per project: it lives in the global config.

## What this project already decided (`decisionDigest`) {#decision-digest}

An agent that asks you something you settled last week is not learning. This keeps a Markdown
digest of the questions this project's sessions actually asked — the options each offered, and
which one you picked — so an agent can read it before asking something similar.

```json
{ "decisionDigest": true }
```

- Or tick it in **Settings → Sessions and background tasks**.
- Written to `~/.mulmoterminal/decisions/<project>.md`, **never into your repository**.
- Refreshed **when the server starts and every 6 hours**, for the directories this host is
  actually working in.
- Read by agents through the bundled **`mulmoterminal-decisions`** skill, which MulmoTerminal
  mirrors into `~/.claude/skills/` like its other skills.
- The digest holds **dated facts, not inferred rules**. "You always pick the recommended option"
  is the kind of thing that reads convincingly and is wrong, and a wrong lesson applied silently
  is worse than no lesson — so the file records what was asked and answered, and says so at the
  top.
- Decisions where you rejected every option and wrote your own answer are kept too. Those are the
  ones worth reading: the question itself was wrong.

**Off by default.** It is an early idea, and it writes a file that would otherwise not exist.

Tick it in **Settings → Sessions and background tasks**. If you edit `~/.mulmoterminal/config.json`
by hand instead, press **Reload config file** in Settings, or restart `mulmoterminal`.

## Put your common commands in the Run menu (`script.json`)

Your project's scripts that can run in a grid cell (dev server, tests, build, and so on).

```json
{ "scripts": [ { "label": "dev", "command": "yarn dev" }, { "label": "test", "command": "yarn test", "cwd": "." } ] }
```

What you write here appears in an empty cell's launcher under **OR RUN A SCRIPT**.

![An empty cell's launcher — cwd preset chips on top (the thin stripe is that directory's colour), OR RUN A SCRIPT from script.json, OR LAUNCH from launchers](../images/config-launcher-chips.png)

*Three settings in one frame: the chips on top are `cwdPresets`, **OR RUN A SCRIPT** is this
`script.json`, and **OR LAUNCH** is `launchers`. The thin stripe down a chip's left edge is the
[colour set for that directory](#per-dir).*

## Every key — `~/.mulmoterminal/config.json` (reference) {#all-keys}

```json
{
  "cwdPresets": [
    { "label": "acme-web", "path": "/Users/you/projects/acme-web" },
    { "label": "acme-api", "path": "/Users/you/projects/acme-api" }
  ],
  "launchers": [
    { "label": "Node REPL", "command": "node" },
    { "label": "htop", "command": "htop" }
  ],
  "quickCommands": [
    { "label": "PR", "text": "PR作って", "agents": ["claude"] },
    { "label": "merge", "text": "mergeして" }
  ],
  "prRepos": ["acme/web", "acme/api"],
  "userMcpServers": [],
  "buttons": [],
  "chips": null
}
```

| Key | Role |
|---|---|
| `cwdPresets` | Working-directory chips in the launcher (`{ label, path }`; click to fill the field, the play icon to launch). Ordered by each directory's [`orderPriority`](#order-priority); the ones that declare none follow, in the order you last launched them. Saved directories are checked when the app loads and when the launcher opens. One that has been deleted (its parent folder still exists) is hidden at once and removed from the list when a check at least a day later still finds it missing; one that could be on an unplugged drive (its parent is missing too or empty, it is a volume's own folder such as `/Volumes/USB`, or it is a symlink to something missing) stays saved but is hidden until it is back |
| `launchers` | The launch commands that appear under "OR LAUNCH" in a grid cell. Only what you add — a plain shell is already the launcher's **Shell** toggle. Up to 20, with a label of up to 40 characters and a command of up to 500 |
| `quickCommands` | Phrases the **phone** offers as chips on a session (`{ label, text, agents? }`). Tapping one fills the input box — it is not sent until you press send. `agents` scopes a chip to any of `"claude"`, `"codex"`, `"antigravity"`, `"grok"`, `"muse"`, `"copilot"`, `"cursor"` / `"shell"`; omit it to offer the chip everywhere. Editable in Settings → **Phone quick commands**. Up to 20, with a label of up to 24 characters and a text of up to 500 |
| `prRepos` | The repos targeted by the cross-repo PR/Issue view. Editable in Settings → **Pull request repos**, where a save takes effect at once; a hand-edit applies on **Reload config file** or a restart (→ [GitHub](github.html#register)) |
| `gitlabHosts` | Hosts running a **self-hosted GitLab**, e.g. `["gitlab.example.com"]`. A URL does not say which forge a host runs, so declaring it is what lets `prRepos` entries on that host be read with `glab`. Needs `glab auth login --hostname <host>`. Editable in Settings → **GitHub and GitLab**, where a save takes effect at once; a hand-edit applies on **Reload config file** or a restart (→ [A GitLab of your own](github.html#a-gitlab-of-your-own-self-hosted)). Up to 20 |
| `repoDirs` | Which local clone work on a repo starts in, when you keep several side by side: `{ "acme/web": "/Users/you/src/web" }`. Only the choice is stored — which clones exist is re-derived from `cwdPresets`, so adding one needs no second edit, and an entry that no longer names a clone of that repo is ignored |
| `userMcpServers` | Your own HTTP MCP servers (`{ id, url }`), merged into the sessions that carry the full GUI MCP. Editable in Settings → **MCP servers**. Up to 20 |
| `issueWorkComments` | Let a cell comment on the issue it is working on — once, edited as the PR opens and merges. **Off by default**; it writes to GitHub, often on somebody else's issue (→ [Telling the issue you are on it](#issue-work-comments)) |
| `buttons` / `chips` | Header buttons / chips. Buttons merge with a project's by `id`; a project's `chips` replace these (→ [Customizing the header](#header)) |
| `providers` | Anthropic-compatible backends (→ [Using another model via OpenRouter](providers.html)) |
| `customAgents` | Your own commands for starting Claude Code, offered in the Agent Picker (→ [Custom agents](#custom-agents)) |
| `soundFile` | The fallback notification sound for every kind (absolute path to an audio file; also settable from the modal) |
| `soundKinds` | Which moments beep. Omit to keep `["finished","waiting"]`; the other kinds (`command-done`, `command-failed`, `session-exited`, `worker-failed`, `pr-ci-failed`) are opt-in, `[]` for silence (→ [Notification sounds](#sounds)) |
| `sounds` | Per-kind sound, e.g. `{ "waiting": "preset:coin" }` — a `preset:<id>` or an absolute path. A kind with no entry uses `soundFile` (→ [Notification sounds](#sounds)) |
| `pushEnabled` | The Web Push master switch (default `false` → [Mobile notifications](notifications.html)) |
| `pushKinds` | Which moments push: `"finished"` (a turn ended) and/or `"waiting"` (the agent stopped to ask). Omit to keep both; `[]` for none (→ [Which moments push](notifications.html#kinds)) |
| `sessionIdleReapDays` | How long a terminal may sit with **nobody attached and no output** before a sweep ends it (default 7 days, `0` disables it, 0–365). An implementer of the [issue loop](issue-to-merge.html) and its reviewer are kept while they are at work. The conversation is not lost — a transcript on disk resumes without the tmux session; the process and its scrollback are. Editable in Settings → **Sessions that survived a restart**, beside the list it acts on |
| `sessionReapIntervalHours` | How often that sweep runs **again while the server is up** (default `0`, which is off — it then runs only at start; 0–168). A server you never restart otherwise never looks again. Weaker than the sweep at start: a session this server holds a pty for is skipped whatever its age. `sessionIdleReapDays` is still the threshold, and at `0` this changes nothing. Saved from Settings, it applies to the running server at once, counted from the last sweep — so saving it repeatedly never delays the next one; a hand-edit applies on **Reload config file** or a restart. Editable in the same Settings section, which shows the value the server is using |
| `worklogEnabled` / `worklogIntervalHours` | The periodic dev-work log — summarizes recent work across your saved directories into weekly wiki pages (default off / 6 hours, clamped to 1–168). Each run spawns an LLM session, so it costs tokens. Editable in Settings → **Sessions and background tasks** |
| `decisionDigest` | Keep a Markdown digest of what this project already decided, for agents to read before asking again. **Off by default** (→ [What this project already decided](#decision-digest)) |
| `terminalSubmit` | Which bytes mean **submit** vs **newline** — `"cr"` (default) or `"esc-cr"` (→ [Enter — submit vs. newline](#terminal-submit)) |
| `themes` | Colour schemes you defined; they appear in Settings' theme picker (→ [Make your own colour scheme](#custom-themes)) |
| `keymap` | User-defined keyboard shortcuts. **Empty by default — nothing is bound** (→ [Keyboard shortcuts](#keymap)) |
| `copyOnSelect` | Put a mouse selection on the clipboard the moment it settles, with no key pressed. **Off by default** (→ [Copy on select](#copy-on-select)) |
| `fileLinkOpensPane` | Open a file path clicked in terminal output in the Files pane beside its cell, on the tiled grid too. **On by default**; `false` keeps a tiled-grid click on its old route (→ [A clicked path opens the pane](#file-link-opens-pane)) |
| `conversationPaneCoversTerminal` | Open the conversation pane over the enlarged terminal instead of beside it. **Off by default** (→ [The conversation pane over the terminal](#conversation-pane-covers-terminal)) |
| `questionPaneEnabled` | Offer a Claude session's question as buttons in a pane beside the enlarged terminal. **Off by default** (→ [Answering from a side pane](#question-pane)) |
| `prWorkdirFooter` | End a created PR's body with `work in <clone>` (→ [Which clone made this PR](#pr-workdir-footer)). **On by default**; `false` opts out |
| `appendSystemPrompt` | Have replies end with a summary of what was asked / achieved / not done (→ [Turning off the closing summary](#append-system-prompt)). **On by default**; `false` opts out, and a directory's `.mulmoterminal.json` wins |
| `toolbarPins` | Pinned collections / feeds that also get a button in the toolbar, e.g. `["collection:works"]`. Empty by default. **Five buttons** are drawn; the array itself may hold more (up to 50) — a key whose pin is currently unpinned is kept, not drawn, so do not tidy those out by hand (→ [A favourite you open all day](#toolbar-pins)) |
| `usageGauge` | The 5h / 7d usage gauge for Claude and Codex in the bar above the grid. Claude is measured by a hidden `claude` making one API call, which counts against those windows; it runs in a folder of MulmoTerminal's own, `~/.mulmoterminal/probe`, which MulmoTerminal marks as trusted in Claude Code's config before the first check; if that cannot be written, the gauge's hover text asks you to accept the prompt there once. **On unless `false`**; off hides the gauge and measures nothing (→ Settings → Grid header read-outs) |
| `usageProbeIntervalMinutes` | How many minutes Claude's reading may age before the gauge measures it again. **Default `10`**, whole minutes from 2 to 60 (→ Settings → Grid header read-outs) |
| `showLoadAverage` | The machine's load average in the bar above the grid. **On unless `false`** (→ Settings → Grid header read-outs) |
| `paletteSearchBox` | A search box in the middle of the top bar, on every screen, that opens the command palette. **Off unless `true`** (→ Settings → Grid header read-outs) |
| `missingDir` | What the launch form does when you start something in a folder that does not exist: `"ask"` (default) offers to create it, to create it and run `git init`, or to cancel; `"create"` and `"create-git"` do that without asking, for a mistyped path too; `"refuse"` never creates one. A folder that exists is left as it is. The choice is under Settings → **Sessions and background tasks** (→ [the launch form](basics.html)) |
| `remoteServer` | **Experimental.** Say the server runs on another machine than your browser (an SSH tunnel — see [Run the server on another machine](remote.html)). Then the actions that act on the server's screen are withheld: the path menu's *Insert a file path* and *Reveal in the file manager* and the launch form's folder button are hidden; a header button, a key or the Files pane asking for the file dialog, the file manager or the OS app says why instead; and a dropped file is always uploaded, never inserted as your machine's path. The launcher opens no browser on the server, and Google sign-in points to `npx mulmoterminal google login` on the server. **Off unless set to `true`**; the box is under Settings → **Sessions and background tasks**. |
| `cockpitLines` | How many lines each cockpit-roster row shows before clamping (default `2 / 2 / 3` → [Cockpit roster line counts](#cockpit-lines)) |
| `cockpitCompact` | `true` cuts each cockpit-roster row to its header and the session name (default `false` → [Compact rows](#cockpit-compact)) |
| `cockpitIdleOneLine` | `true` cuts an idle cockpit-roster row to one line, the session name (default `false` → [Idle rows on one line](#cockpit-idle-one-line)) |
| `cockpitStove` | `false` takes away the stove, one burner per project above the cockpit roster (default `true` → [One burner per project](#cockpit-stove)) |
| `fontFamily` | The font every terminal renders in — a CSS font-family stack (→ [Terminal font](#font-family)) |

### Keys this version doesn't know are kept {#unknown-keys}

Every MulmoTerminal on the machine reads and writes this one file, so a key written by a newer
version can be saved over by an older one. It isn't: **a top-level key this build doesn't
recognise is written back untouched**, and so is a `keymap` entry naming an action it doesn't know.
Run an older and a newer version side by side, or go back to an older one for an afternoon, and
the newer version's settings are still there when you come back.

A typo survives the same way — `copyOnSlect`, or a keymap entry for `zoom-toogle`, stays in the file
rather than being quietly dropped (the startup warning names the keymap one; remove it by editing the file).
That is the intended trade: a setting that "doesn't work" is easier to spot when the line is still
there to look at.

## Environment variables — port, bind address, binaries {#env}

| Variable | Default | Role |
|---|---|---|
| `CLAUDE_CWD` / `--cwd` | The directory you run `npx mulmoterminal@latest` in (only `~/mulmoclaude` when the server is started directly) | The default working directory (the PTY's cwd), settled in the order `--cwd`, the `CLAUDE_CWD` environment variable, then the directory you ran the launcher in. **A Claude, Codex or Copilot session launched in this same directory has every GUI tool** (not Antigravity, Grok, Muse or Cursor — each takes what its directory registered — and not a Shell or any other launch command → [which directory to launch in](basics.html#launch-dir)) |
| `PORT` | `34567` | The server port |
| `MULMOTERMINAL_HOST` | `127.0.0.1` | The interface the server binds to (→ [below](#bind-host)) |
| `MULMOTERMINAL_ALLOWED_ORIGINS` | *(none)* | Extra names the server answers to, comma-separated: requests addressed to any other name are refused, and terminals attach only from these origins (and localhost). Only needed alongside a wider `MULMOTERMINAL_HOST` (→ [below](#bind-host)) |
| `MULMOTERMINAL_HOME` | `~/.mulmoterminal` | The root for managed git worktrees |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code's own config directory. MulmoTerminal reads Claude's transcripts (`projects/`), prompt history (`history.jsonl`) and user skills (`skills/`) from it, and `.claude.json` from **inside** it (unset: `~/.claude.json`) to tell whether the per-project GUI MCP server is registered. Set it in the environment MulmoTerminal starts from, so it matches the one Claude runs under |
| `MULMOCLAUDE_WORKSPACE_PATH` | `~/mulmoclaude` | Where the managed MulmoClaude workspace lives. Presets and helps are seeded **only** into this directory, so launching in an arbitrary project never writes them there. Set it to the same value MulmoClaude uses |
| `MULMOTERMINAL_NO_SKILL_INSTALL` | *(none)* | Set to any value to skip installing the bundled skills (`mulmoterminal-config` and the `-dirs` / `-theme` / `-header` / `-keys` / `-model` / `-notify` / `-bug-report` / `-decisions` family) into Claude's skills root (`~/.claude/skills/`, and `$CLAUDE_CONFIG_DIR/skills/` as well when that is set) and the Codex skills root on startup |
| `GEMINI_IMAGE_MODEL` | `gemini-3.1-flash-image-preview` | The model used for image generation (needs `GEMINI_API_KEY`). The default is a Google **preview** model, which Google may retire — pin a stable one here (e.g. `gemini-2.5-flash-image`) if image generation stops working |

### Who can reach the server (`MULMOTERMINAL_HOST`) {#bind-host}

The server binds to **loopback only**, so it answers this machine and nothing else. That is the
right default because **MulmoTerminal has no login of its own**: anything that can open a socket
to it can read your sessions, browse files under a session's directory, and start terminals.

Set `MULMOTERMINAL_HOST` to widen that deliberately — `0.0.0.0` for every interface, or one
address. `localhost` is accepted and normally resolves to loopback (a hosts file can point it
elsewhere). Whenever the address the server actually bound is not loopback, it prints a warning at
startup, because there is no other signal that it happened.

```bash
MULMOTERMINAL_HOST=0.0.0.0 npx mulmoterminal@latest   # trusted networks only — see the caveat below
```

Binding wider is not by itself enough to open the page **from another machine**. The server answers
only requests addressed to *localhost* plus **the names you configure** (the `Host` header), and the
same-origin checks that protect the terminal WebSockets use the same list. So a browser reaching
`http://<address>:34567` has to be one of those, or every request is refused with `403` and a line
naming the setting to add.

Naming a single address does both at once:

```bash
MULMOTERMINAL_HOST=192.168.11.6 npx mulmoterminal@latest   # binds there AND accepts that origin
```

A wildcard cannot: `0.0.0.0` means *every* interface, so there is no single address to accept —
say which one you actually open.

```bash
MULMOTERMINAL_HOST=0.0.0.0 MULMOTERMINAL_ALLOWED_ORIGINS=nuc.local npx mulmoterminal@latest
```

`MULMOTERMINAL_ALLOWED_ORIGINS` takes a comma-separated list; each entry is a host (`nuc.local`,
`192.168.11.6`, `[fe80::1]`) or a whole origin (`http://nuc.local:34567`). The port is not part of
the decision, so one entry covers the server and the Vite dev port alike. The startup warning
prints the list it ended up with — if a browser cannot attach, read that line first.

#### Which setups this changes, and which it does not {#bind-host-scope}

Both variables are **opt-in, and nothing happens without them**. If you have never set either, the
server accepts localhost only.

| What you set | What a browser may attach from |
|---|---|
| *(nothing — the default)* | localhost only, and the server is not reachable from another machine at all |
| `MULMOTERMINAL_HOST=0.0.0.0` | localhost only. A wildcard names every interface, so no single address can be inferred from it |
| Port-forwarding (a container binding `0.0.0.0` inside, browser on `localhost` outside) | localhost — which is what the browser is using, so this needs nothing further |
| `MULMOTERMINAL_HOST=<one address>` | localhost **and that address** |
| `MULMOTERMINAL_ALLOWED_ORIGINS=<list>` | localhost **and everything on the list** |

Naming an origin decides **which pages may drive this server**. It is not a login — there still
isn't one — and it does not decide who can *reach* the port; that is the bind, and on a widened
bind anything that can open a socket is already trusted, browser or not.

The opt-in also covers **port-forwarding**, where none of this is needed: a **Docker container** or
**WSL** must bind `0.0.0.0` inside for the mapping to reach it, while the browser outside still
connects to `localhost` and is allowed for that reason alone.

{: .warning }
> Naming an origin says **which pages may drive this server**. It does not add a login — there
> still isn't one — and it does not make the server safe to expose. A request that **changes**
> something (and every terminal WebSocket) is still refused when it sends *no* `Origin` and does
> not come from this machine, whatever you name here.

Reads are not judged by origin at all. A browser sends no `Origin` on a same-origin `GET`, so the
check cannot tell one from a cross-site `<img>` load and would only refuse the page you opened
yourself. What a read IS judged by is the **name it was addressed to**: a site that rebinds its own
DNS name to this machine makes its reads look same-origin, but they still carry that site's name, and
a name that is neither localhost nor on your list is refused. A name you configured is
answered, so list only names you control. Beyond that, what protects a read is the bind, which is why the
warning above says a widened bind trusts anything that can reach the port.

You do **not** need this to use MulmoTerminal from your phone: the phone companion talks to the
host over Firestore, not over your local network (→ [from your phone](phone.html)).

---

← [Back to the feature reference](features.html) / [Guide contents](index.html)
