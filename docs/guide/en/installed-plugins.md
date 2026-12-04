---
title: Installed plugins — add your own GUI tools from npm or GitHub
nav_title: Installed plugins
layout: default
parent: Extensions
grand_parent: English
nav_order: 8
description: Add a gui-chat-protocol plugin — one repository, one plugin — to the workspace so the agent can call its tool and its result is drawn on the Canvas. Shared with MulmoClaude. How to install one with `mulmoterminal plugin add` (or by hand), which cells get it and who asks before it runs, where its data lives, how to remove it, what to check when it does not load, and what a plugin must ship.
---

# Installed plugins

An **installed plugin** is a tool you add to MulmoTerminal yourself. It is a
[gui-chat-protocol](https://www.npmjs.com/package/gui-chat-protocol) plugin, published as one npm
package (or one GitHub repository): a **tool** the agent can call, and a **View** that draws the
tool's result on the [Canvas](glossary.html#gui-panel) beside the cell. Installed plugins are
[Mulmo Apps](mulmo-apps.html) — read that page first for what they are and how to make one.

![An installed plugin's View on the Canvas: a weather forecast drawn by @gui-chat-plugin/weather, called from a cell in the workspace](../images/installed-plugin-canvas.png)

Installed plugins live in the **workspace's plugin ledger**, the same one MulmoClaude reads. A
plugin you install for one app is loaded by the other, and it keeps one set of saved data between
them.

> Install one from **Settings → Models & servers → Installed plugins**, or from the command line with
> `mulmoterminal plugin add`. Both do the same thing to the same ledger.

## Before you start: which folder is the workspace {#workspace}

Everything below happens in the **[workspace](glossary.html#workspace)** — the folder
MulmoTerminal prints as `Workspace: …` when it starts. It is, in this order:

1. the folder you pass with `--cwd`,
2. the `CLAUDE_CWD` environment variable,
3. otherwise **the folder you ran `npx mulmoterminal` in**.

**To share installed plugins with MulmoClaude, both apps must use the same workspace** —
`~/mulmoclaude` unless you changed it. If you usually start MulmoTerminal from somewhere else, start
it with `npx mulmoterminal --cwd ~/mulmoclaude`. Started in a different folder, MulmoTerminal reads
that folder's own ledger instead, which does not hold what you installed for MulmoClaude.

The ledger and the package files are in the workspace's `plugins` folder:

```text
<workspace>/plugins/
  plugins.json                         ← the ledger: one entry per installed plugin
  gui-chat-plugin-weather-2.1.0-0123456789ab.tgz  ← the package files
  .cache/<name>/<version>/<key>/       ← where each package is unpacked (made for you)
```

## Install a plugin {#install}

### 1. Add it

**From Settings.** Open **Settings → Models & servers → Installed plugins**, type the package name
(or `github:owner/repo#tag`) under **Add a plugin**, and press **Check**. MulmoTerminal downloads and
checks it — installing nothing yet — and shows its name, version, where it comes from, and the
version it replaces. Press **Install** to install exactly what was shown: if the package changed in
between, or what is installed changed (from another window, or the command line), it is refused and
you are asked to check again. The workspace is the one this server is
running in, and the section shows its ledger's path.

**From the command line** — the same, in a terminal:

From npm, by package name — optionally with a version or a dist-tag:

```bash
npx mulmoterminal@latest plugin add @gui-chat-plugin/weather
npx mulmoterminal@latest plugin add @gui-chat-plugin/weather@2.1.0
```

From a GitHub repository, by its **release** — the latest one, or the tag after `#`:

```bash
npx mulmoterminal@latest plugin add github:owner/repo
npx mulmoterminal@latest plugin add github:owner/repo#v1.0.0
```

The address a browser shows works too — `https://github.com/owner/repo` for the latest release,
`https://github.com/owner/repo/releases/tag/v1.0.0` for that tag — and is recorded as the `github:` form.

The release must have exactly one `.tgz` file attached (see [Publishing](#publish)); a repository is
not built on your machine.

**Example: a PDF viewer from GitHub.** [gui-chat-plugin-pdf](https://github.com/michiof/gui-chat-plugin-pdf)
adds a `presentPdf` tool that shows a PDF as a card on the Canvas. It is not on npm; install it from its
release:

```bash
npx mulmoterminal@latest plugin add github:michiof/gui-chat-plugin-pdf#v0.1.0
```

Then ask the agent to show a PDF by its path — "show me ~/Downloads/report.pdf".

From a **package file** on your machine — the `.tgz` that `npm pack` makes — by its path, from the
folder you run the command in:

```bash
npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz
```

The file is checked the same way and copied into `plugins/`, so it can be deleted afterwards. A plugin
**folder** is refused: run `npm pack` in it first, since packing runs the package's own scripts and
installing never runs plugin code. Settings does not take a file path; use the command.

**A private repository** needs a GitHub token that can read it, in the `GITHUB_TOKEN` environment
variable. Without one GitHub answers 404, as it does for a repository that does not exist, and
MulmoTerminal says so. The command reads it from the shell you run it in:

```bash
GITHUB_TOKEN=$(gh auth token) npx mulmoterminal@latest plugin add github:owner/private-repo#v1.0.0
```

**Settings** reads it once, when MulmoTerminal starts, so start MulmoTerminal with it set. The token
is sent to GitHub's API only, and is written to neither the ledger nor the log. With it, GitHub also
allows more requests per hour.

Run it with the same workspace you start MulmoTerminal with: add `--cwd <folder>` when you start it
with `--cwd`. The command prints the ledger it is editing on its first line, so you can check.

It downloads the package, checks it, and shows what it is about to install before asking:

```text
Ledger: /Users/you/mulmoclaude/plugins/plugins.json
About to install @gui-chat-plugin/weather@2.1.0
  from npm:@gui-chat-plugin/weather@2.1.0
  Its code is not run now; MulmoTerminal runs it when it loads the plugin, a moment after this if it is running.
Install it? [y/N]
```

Answer `y`. `--yes` skips the question (and is required when there is no terminal to ask in).

What is checked before a package file or ledger entry is written (answering no, or a failed check, writes
neither — at most an empty `plugins/` folder is left behind):

- **From npm** — the file's hash matches the one the registry published for that version.
- **From GitHub** — the file's hash matches the one GitHub recorded for the release file, when GitHub
  recorded one.
- **Either way** — the package's name and an exact version, a server entry that is a file inside the
  package, no link inside it that leads outside, and a size limit. A plugin whose tool has the same name
  as one MulmoTerminal already has is not caught here, because finding the name means running the
  plugin's code: it is skipped when MulmoTerminal starts, and the output says so
  ([troubleshooting](#troubleshooting)).

### 2. Let MulmoTerminal pick it up

A running MulmoTerminal reads `plugins/` again a moment after any change — an install or removal
from the command or Settings, a hand edit of `plugins.json`, or MulmoClaude on the same workspace —
and logs `[plugins/runtime] reloaded`. From then on, cells started after that get the tool, and Settings
and `/api/plugins/runtime/list` show it. A **Claude Code** agent that was already running is told
over MCP and lists its tools again, and an open page loads the new or reinstalled View by itself. One
thing does not follow yet: another agent that was **already running** (codex, for one) keeps the tool
list it started with (start a new cell, or restart that agent). A MulmoTerminal that
is not running loads the plugins when it starts.

### 3. Check it loaded

The output names each plugin it unpacked and how many loaded, at start and at each reload:

```text
[plugins/runtime] extracted { name: '@gui-chat-plugin/weather', version: '2.1.0' }
[plugins/runtime] loaded { requested: 1, succeeded: 1 }
```

`succeeded` lower than `requested` means one did not load — see [When a plugin does not load](#troubleshooting).
`succeeded` is counted before the tool names are compared, though: a plugin whose tool has a name
MulmoTerminal (or an earlier plugin) already uses counts as loaded, and is then dropped with a line
`tool "…" is not offered`. So the check that settles it is
`http://localhost:34567/api/plugins/runtime/list` (your port, if you changed it): it lists only the
plugins whose tool is actually offered, and the tool each one offers.

### Installing by hand {#by-hand}

The command does exactly this, and you can do it yourself — for a package file you built, for example.

#### 1. Get the package file

A plugin is installed from its **package file** (`.tgz`) — the file npm itself downloads.

- **From npm** — in any folder, `npm pack <package name>` downloads it:

  ```bash
  npm pack @gui-chat-plugin/weather
  # → gui-chat-plugin-weather-2.1.0.tgz
  ```

- **From a GitHub repository** — download the `.tgz` attached to one of its **Releases**. A
  repository that publishes one makes it with `npm pack` (see [Publishing](#publish) below). A
  repository without a release file has to be built first: clone it, run its build, then `npm pack`
  in it.

#### 2. Put it in the plugins folder

Move the `.tgz` into `<workspace>/plugins/` (make the folder if it is not there).

#### 3. Add it to the ledger

Open `<workspace>/plugins/plugins.json` (create it with `[]` if it does not exist) and add one entry:

```json
[
  {
    "name": "@gui-chat-plugin/weather",
    "version": "2.1.0",
    "tgz": "gui-chat-plugin-weather-2.1.0.tgz",
    "installedAt": "2026-11-30T00:00:00.000Z"
  }
]
```

| Field | What it is |
|---|---|
| `name` | the package's name, exactly as in its `package.json` (with the `@scope/` if it has one) |
| `version` | the package's version |
| `tgz` | the file name you put in `plugins/` — a name, not a path |
| `installedAt` | when you installed it, as an ISO date; any date works |

All four are required. An entry missing one is ignored, and so is everything in the file if it is
not a JSON list.

A running MulmoTerminal picks the change up a moment after you save the file, as [above](#install).

## Which cells get the tool {#which-cells}

An installed plugin's tool belongs to its own tool group, **`plugins`**, next to `render`, `data`,
`media` and `external`. Which cells have it follows the same rules as the other groups
([Which directory to launch in](basics.html#launch-dir)):

| Cell | Has the installed tools |
|---|---|
| Claude, Codex or Copilot in the **workspace** | yes, with nothing to turn on |
| Claude, Codex or Copilot in a **project folder** | when the folder has **Installed plugins (plugins MCPs)** switched on in the launch form |
| Antigravity, Grok, Muse or Cursor, **anywhere** | when the folder has **Installed plugins (plugins MCPs)** switched on ([why](basics.html#antigravity-gui-tools)) |
| a Shell, or a launch command | no |

The **Installed plugins (plugins MCPs)** switch is in the launch form with the other tool-group
switches, and it registers the MCP server `mulmoterminal-plugins` for that folder, the way the
others register theirs. It is there even when nothing is installed; then it adds nothing.

**A cell without the group can still use an app you name.** Ask the agent for it by name — *"use
retouchPhoto on ~/Desktop/a.jpg"* — and it can run `mulmoterminal app <tool> '<arguments as JSON>'`:
the result is put on that cell's Canvas (press the cell's **Canvas** button to see it). This works for
every app in a tool group, not only installed plugins; `mulmoterminal app list` names them and
`mulmoterminal app describe <tool>` prints the arguments one takes. The bundled skill `mulmoterminal-app`
tells the agent how, and to do it only for an app you named.

**Or open one yourself.** The Canvas has an **Apps** button in its header. It lists the same apps; pick
one, fill in the form built from its arguments (a field for a file path has a **Choose…** button), and
press **Open on Canvas**. The card appears on that cell's Canvas, and the agent is not asked. A field
that takes an object or a list is typed as JSON; an object field nothing inside is required for can be
left empty. The button is not shown on a cell running on another machine. The command palette's **Apps on the Canvas** (the `apps-open` action, which a `keymap` entry can bind) opens the same list for the current terminal. Tools that
publish or act in your account (`manageSharedApp`, `useSharedApp`, `manageShapeScript`) keep their
permission prompt and are not offered this way. A cell that was limited to some groups when it was
started is still refused the others. In a Shell cell, pass `--session <id>`.

## Using it {#use}

Ask the agent for what the plugin does — "what is the weather in Tokyo?" — and it calls the tool.
When the result carries something to show, the plugin's View draws it on the Canvas, as in the
picture at the top. The Canvas's own list of tools to ask for names installed tools too, under their
group.

### Who asks before it runs {#approval}

An installed plugin is code someone else wrote, so **MulmoTerminal never puts its tool on a list of
tools to run without asking**. Whether you are then asked depends on the agent, and on the mode
MulmoTerminal starts it in — and most agents are started in a mode that does not ask about anything:

| Agent | Asked before an installed tool runs? |
|---|---|
| Codex in a project folder | **yes** — the `plugins` server is the one group Codex is not told to approve |
| Codex in the workspace | no — a workspace Codex cell gets every tool on one server, approved as a whole |
| Claude | Claude Code decides: cells run in its `auto` permission mode (`CLAUDE_PERMISSION_MODE`), where it judges each call itself. Set `CLAUDE_PERMISSION_MODE=default` to be asked |
| Copilot | no — started with `--allow-all-tools` |
| Antigravity, Grok | no — started with their own approve-everything flags |
| Muse | no — started with `--yolo` |
| Cursor | no — started with `--force` |

So treat installing a plugin as letting the agent run it. **Install only plugins you trust**: the
tool runs inside MulmoTerminal's server with what that server can reach, and its View runs in the
same page as MulmoTerminal itself.

## Where its data lives {#data}

A plugin that saves something gets two folders of its own, named after the package with
`encodeURIComponent` — the same names MulmoClaude uses, so both apps see one set of data:

```text
<workspace>/data/plugins/%40gui-chat-plugin%2Fweather/
<workspace>/config/plugins/%40gui-chat-plugin%2Fweather/
```

Earlier versions of MulmoTerminal named them `_gui-chat-plugin_weather`. A folder under that old
name is moved to the new name the first time the plugin uses it. If **both** names exist, the new
one (MulmoClaude's) is used and the old one is left as it was, with a warning in the output naming
both — nothing is merged or deleted.

## Update or remove a plugin {#update-remove}

- **See what is installed** — **Settings → Installed plugins** lists each one, with the tool it offers
  or *not loaded* (a running MulmoTerminal loads it a moment after the change; if it stays, see
  [troubleshooting](#troubleshooting)). From a terminal:
  `npx mulmoterminal@latest plugin list`.
- **Update** — `plugin add` the new version (or the name alone, for the latest); it replaces the
  installed one and says which version it replaced; a running MulmoTerminal picks it up. The old version's files stay in
  `plugins/` and `.cache/` unused; you can delete them.
- **Remove** — the remove button on its row in Settings, or `npx mulmoterminal@latest plugin remove <name>`; a running MulmoTerminal withdraws the tool. It takes the entry out
  of `plugins.json` (by hand: delete the entry). The `.tgz`, its `.cache/` folder and its data folders
  stay until you delete them. Deleting the data folders deletes what the plugin saved, in MulmoClaude too.

## When a plugin does not load {#troubleshooting}

When a plugin is skipped, the reason is printed when MulmoTerminal starts, on a line beginning
`[plugins/runtime]` (an error the line carries follows it). MulmoTerminal itself always starts.
These are the lines the loader prints:

| The line says | What to do |
|---|---|
| `tgz missing — skipping` | the `tgz` name does not match a file in `plugins/` |
| `ledger entry tgz escapes plugins root — skipping` | `tgz` must be a file name, not a path like `../x.tgz` |
| `ledger entry escapes plugin cache root — skipping` | `name` or `version` contains `..` |
| `extract failed` | the package could not be unpacked — check the file is a complete package file (download it again), that the workspace is writable, and that the disk has room |
| `package.json read/parse failed` / `package.json is not an object — skipping` | the package has no readable `package.json` — not a built npm package |
| `no entry specifier in package.json — skipping` | its `package.json` names no server entry (`exports`, `module` or `main`) |
| `no TOOL_DEFINITION export — skipping` / `plugin module namespace is not an object — skipping` / `import failed` | the package is not a gui-chat-protocol plugin, or its server bundle needs files it did not ship |
| `no execute handler matching TOOL_DEFINITION.name — dispatch will fail` | not a skip: the tool is listed, but calling it fails, because no function is named after `TOOL_DEFINITION.name` |
| `tool "…" is not offered — MulmoTerminal ships a tool with that name` | the plugin reuses a name a built-in tool has; the built-in keeps it |
| `tool "…" is not offered — a plugin earlier in the ledger already offers it` | two plugins offer one tool name; the first entry wins |
| `ledger unreadable` | `plugins.json` could not be read, or is not valid JSON. At start no installed plugin loads; while MulmoTerminal runs, the plugins it already offers stay until the file reads again. (Valid JSON that is not a list prints nothing at start-up: the server reads it as an empty ledger. `plugin list` and `plugin add` refuse it as unreadable instead, so it is not overwritten.) |

If the tool works but **nothing is drawn on the Canvas**:

- the browser's console has a line `[plugins/runtime] <name>: …/dist/vue.js exports no
  plugin.viewComponent — its results are not drawn` — the package has no View for this app;
- or a line `[plugins/runtime] <name>: View did not load` — its `dist/vue.js` is missing or failed to
  load (the error follows it);
- or the tool's result carries nothing to draw (no `data` — see below), which is the plugin's choice.

On a [remote host's](remote.html) cell, a result from a plugin installed **on that host** is not drawn:
this page loads only the Views of plugins installed on the machine it is connected to. If the same
plugin is installed here too, its card is listed by name; otherwise it is not shown.

## Writing a plugin {#write}

A plugin is an npm package. This is what MulmoTerminal (and MulmoClaude) need from it. How it is
installed, loaded, called and drawn, step by step, is in [Plugin development](plugin-development.html).

To have an agent build one with you instead, press **Make a plugin** above the list in Settings →
Installed plugins ([Let an agent build it with you](plugin-development.html#skill)).

### What the package must contain

| File | What it is |
|---|---|
| the server entry | the **server** side, an ES module: the tool's definition and the code that runs when it is called. `package.json` names it — through `exports` (its `"."` entry, `import` or `default`), else `module`, else `main`; `dist/index.js` by convention. **Bundle everything it imports into it** — it is loaded from an unpacked folder that has no `node_modules`. Node's built-in modules are fine. |
| `dist/vue.js` | the **View**, an ES module for the browser, at exactly this path. It may import `vue` and `gui-chat-protocol/vue` and nothing else from outside — those two are handed the app's own copies; bundle everything else. Optional: without it the tool still works for the agent, but nothing is drawn on the Canvas. |
| `dist/style.css` | the View's styles, at exactly this path. They are applied inside the card only, so they cannot change the rest of the page. Optional. |
| `package.json` | `name`, `version`, and the server entry above |

### The server side

The server entry exports the tool's definition and its code, in either of two shapes:

- **a factory** (recommended) — `export default definePlugin((runtime) => ({ TOOL_DEFINITION, async <toolName>(args) { … } }))`,
  with `definePlugin` from `gui-chat-protocol`. `runtime` gives the plugin its own folders
  (`files.data`, `files.config` — [above](#data)), a `fetch` with a timeout, a logger, and the locale.
- **plain exports** — `export const TOOL_DEFINITION = { … }` and `export async function <toolName>(context, args) { … }`.

The function is named after `TOOL_DEFINITION.name`. Two rules:

- **Return `data` to be drawn.** The Canvas draws a result only when it has a `data` field. The agent
  is told `message`, and `instructions` if it should do something next; `jsonData` is not passed to
  it. A result with neither `message` nor `instructions` reaches the agent as "Done".
- **Do not read or write files while the factory runs** — only inside the tool's function. The
  factory is called before the folders are ready, so a file call made there fails (and in
  MulmoClaude's MCP process it throws).

### The View

`dist/vue.js` exports one object named `plugin`, holding `toolDefinition` and `viewComponent` — as
`export const plugin = { … }`, or as the default export's `plugin`. The View is given the result to draw as `selectedResult`, and it can call
its own tool again through `useRuntime().dispatch(...)` from `gui-chat-protocol/vue`.

### Start from the template

MulmoClaude's repository has a template generator, `create-mulmoclaude-plugin`, that writes a working
plugin of this shape: a counter with a factory, a View, translations, the two bundles, and a release
workflow. Run it with `npx`, in the folder you want the plugin's folder in:

```bash
npx create-mulmoclaude-plugin @you/my-plugin
cd my-plugin && yarn install && yarn build
```

The generated `README.md` explains each file. The sample's tool answers `{ message, data }` —
`message` for the agent, `data` for the card — so a call draws the counter on the Canvas.

To try your plugin in MulmoTerminal before publishing it, run `npm pack` in its folder, add the
`.tgz` with `npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz` ([above](#install)); a
running MulmoTerminal picks it up in a moment. (MulmoClaude can load it straight
from `dist/` with `mulmoclaude --dev-plugin <folder>`.)

### Publishing {#publish}

Publish on npm, as a GitHub release, or both. One repository holds one plugin.

- **npm** — `npm publish --access public` (a scoped name such as `@you/my-plugin` is installable by
  others only when public). Users install it by name:
  `npx mulmoterminal@latest plugin add @you/my-plugin`.
- **GitHub release** — users install `github:you/my-plugin#v0.1.0`, and that release needs exactly
  **one** `.tgz` file attached: the output of `npm pack`, so users get a built package and build
  nothing themselves. A plugin made from the template does this for you, from its GitHub
  repository. Bump `version` in `package.json`, commit it together with the lockfile (`yarn.lock`,
  or `package-lock.json`), and push a tag of the same version:

  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

  The template's `.github/workflows/release.yml` then builds the plugin, runs `npm pack`, and
  attaches that file to the tag's release, creating the release if there is none. It stops when no
  lockfile is committed, when the tag does not match `package.json`'s version, and when the release
  already holds a different `.tgz`. Without the template, run `npm pack` yourself and
  attach the file to the release.

## Related

- [Plugin development — how installed plugins work](plugin-development.html)
- [Which directory to launch in — the workspace or a project](basics.html#launch-dir)
- [Antigravity, Grok, Muse and Cursor register everywhere](basics.html#antigravity-gui-tools)
- [The workspace](glossary.html#workspace)
- MulmoClaude's own notes on the ledger: [docs/plugin-runtime.md](https://github.com/receptron/mulmoclaude/blob/main/docs/plugin-runtime.md)
