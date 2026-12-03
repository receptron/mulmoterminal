---
title: Plugin development — how installed plugins work
nav_title: Plugin development
layout: default
parent: Extensions
grand_parent: English
nav_order: 9
description: For plugin authors. The whole path of a gui-chat-protocol plugin through MulmoTerminal — the package, the three ways it is installed (npm, a GitHub release, a local .tgz), what is checked, the ledger, how it is loaded at start, how a tool call reaches its code and how its result is drawn, the runtime it is handed, the development loop, and what is not there yet.
---

# Plugin development

This page is for **people writing a plugin**. It describes how MulmoTerminal installs, loads and
runs one, so you can tell where a problem is when your plugin does not appear or does not draw.
To install someone else's plugin, read [Installed plugins](installed-plugins.html) instead. What a
package must contain is listed there too, under [Writing a plugin](installed-plugins.html#write). For
what a plugin (a Mulmo App) is, and the short way to make and share one, see
[Mulmo Apps and MulmoKit](mulmo-apps.html).

All of this is shared with MulmoClaude. Both apps read the same ledger in the same
[workspace](glossary.html#workspace) with the same code (`@mulmoclaude/core/runtime-plugins`), so a
plugin that works in one loads the same way in the other.

## The whole path at a glance {#overview}

1. **Build.** You build a package with two bundles: a server entry and a browser View (`dist/vue.js`).
2. **Pack.** `npm pack` turns it into a `.tgz`.
3. **Publish.** You publish the `.tgz` to npm, attach it to a GitHub release, or keep it on disk.
4. **Install.** `mulmoterminal plugin add` (or Settings) downloads or reads the `.tgz` and checks it. After
   you confirm, it copies the file into `<workspace>/plugins/` and adds an entry to
   `<workspace>/plugins/plugins.json`, **the ledger**. None of the plugin's code runs at this step.
5. **Start.** When MulmoTerminal starts, it reads the ledger, unpacks each `.tgz` into
   `plugins/.cache/<name>/<version>/<content key>/` (the sha256 of the package file), and imports its server entry. The plugin's tool joins the tool
   list of the cells that get the `plugins` group.
6. **Call.** The agent calls the tool. The call goes through MulmoTerminal's MCP server to
   `POST /api/plugin/<toolName>`, which runs your handler.
7. **Draw.** If the answer has `data`, it is published to the Canvas. The browser imports your
   `dist/vue.js` and draws the result with it.

Step 5 also happens **while MulmoTerminal runs**: it reads `plugins/` again a moment after a change and
offers the tool to cells started from then on. A Claude Code agent that was already running is told
over MCP and lists its tools again; other agents (codex, for one) keep their list until restarted. A page
that is open loads the new or reinstalled View on its own, and drops a removed one.

## Installing: the three sources {#sources}

| Source | How it is written | CLI | Settings | What is checked |
|---|---|---|---|---|
| npm | `@scope/name`, `name@1.2.3`, `name@beta` | yes | yes | The tarball against the registry's `dist.integrity` (sha512 / sha384 / sha256). The package's name and version must be the ones asked for. A version range is refused. |
| GitHub release | `github:owner/repo`, `github:owner/repo#v1.0.0` | yes | yes | The release must have **exactly one** `.tgz` asset. Its bytes are checked against GitHub's recorded `sha256:` digest when there is one. |
| A file on disk | `./my-plugin-0.1.0.tgz`, `file:<path>.tgz` | yes | **no** | Read from one open handle, never fetched. Something that is not a regular file is refused. |

The CLI turns a relative path into an absolute one before it calls core. A **folder** is refused:
packing it would run the package's own scripts, and installing never runs plugin code. Run `npm pack`
in it yourself. Settings refuses file paths, so a page cannot make the server read paths on this
machine.

**A private GitHub repository** needs a token in `GITHUB_TOKEN`. The CLI reads it from its shell;
Settings reads it once, when MulmoTerminal starts. Without one, GitHub answers 404, as it does for a
repository that does not exist, and MulmoTerminal adds a line saying so. The token is sent only to
GitHub's API and is written nowhere.

Every source then goes through the same checks, in `@mulmoclaude/core`:

- **Size.** The download, or the file, must fit in 50 MiB. The package must expand to at most
  256 MiB, which is measured while it is inflated, before anything is unpacked.
- **Contents.** It is unpacked into a temporary folder beside `plugins/`. A package holding a link
  that leads outside itself is refused.
- **`package.json`.** It must have an npm package name, an exact version, and a server entry that
  exists inside the package (`exports["."]`, then `module`, then `main`).
- **Confirmation.** The plan is shown: the name, the resolved version, the source, and the entry it
  replaces. Nothing is written until you confirm.
- **Copying.** The `.tgz` is copied into `plugins/` under npm's file name plus a short hash of its
  bytes (`scope-name-1.2.3-0123456789ab.tgz`). A file with that name is never overwritten with
  different bytes.

## The ledger {#ledger}

`<workspace>/plugins/plugins.json` is a JSON array, one entry per plugin name:

```json
[
  {
    "name": "@you/my-plugin",
    "version": "0.1.0",
    "tgz": "you-my-plugin-0.1.0-0123456789ab.tgz",
    "installedAt": "2026-12-01T00:00:00.000Z",
    "source": "github:you/my-plugin#v0.1.0"
  }
]
```

- `source` is `npm:<name>@<version>`, `github:<owner>/<repo>#<tag>`, or `file:<absolute path>`. It is
  only a label: loading uses `tgz`, so a `file:` entry keeps working after the original file is
  deleted.
- Installing a name that is already there **replaces** its entry. The same version with different bytes
  unpacks to a folder of its own, so a running MulmoTerminal loads the new code at its next reload; the
  old folder is left on disk (nothing a running server may be serving is deleted).
- Removing a plugin (`plugin remove`) takes out the entry only. The `.tgz`, the unpacked copy and the
  plugin's data stay.
- An entry the parser does not accept is skipped at start and kept when the ledger is rewritten. A
  ledger that is not a JSON array is refused, not overwritten.

## Loading at start {#loading}

At start, MulmoTerminal reads the ledger of the workspace it was started with: `--cwd`, then
`CLAUDE_CWD`, then the current folder.

1. Each entry's `.tgz` is unpacked into `plugins/.cache/<name>/<version>/<content key>/`, keyed by the
   sha256 of the package file. A marker file records that the unpacking is done, so a later load of the
   same bytes does not repeat it, and a plugin already loaded from that folder is reused rather than
   imported again. An entry whose files resolve outside
   that folder is skipped.
2. The server entry is imported. It may be either of two shapes:
   - **A factory** (`export default definePlugin((runtime) => ({ TOOL_DEFINITION, async <toolName>(args) {…} }))`).
     It is called once, with [the runtime](#runtime).
   - **Plain exports** (`TOOL_DEFINITION` and a function named after the tool).
3. **Admission.** A tool name that a tool shipped with MulmoTerminal already uses is not offered.
   Between two installed plugins with one tool name, the first in the ledger wins. MulmoClaude uses
   the same rule.
4. The tool joins the **`plugins` group**.
   - The group decides which cells see the tool: see [Which cells get the tool](installed-plugins.html#which-cells).
   - An installed tool is **never pre-approved**, even where every other GUI tool is, so the agent
     asks before running it.

The server log shows each step with the prefix `[plugins/runtime]`:

- `extracted`;
- `loaded { requested, succeeded }`;
- `tool "<name>" is not offered — …` when a tool loses its name.

An entry that fails to unpack or import is logged and skipped. An entry the ledger parser does not
accept (a missing field, a wrong type) is skipped without a log line. Neither stops the server.

## A tool call {#calling}

1. The agent calls `mcp__…__<toolName>` with arguments that match `TOOL_DEFINITION.parameters`. Those
   parameters are passed to the agent as the MCP input schema unchanged.
2. MulmoTerminal's MCP server posts the arguments to `POST /api/plugin/<toolName>`, which calls your
   handler with them.
3. Your handler returns an object. MulmoTerminal reads these fields:

   | Field | Goes to |
   |---|---|
   | `message` | the agent, as the tool's text result |
   | `instructions` | the agent, after `message`, when it should do something next |
   | `data` | **the Canvas**: a result is drawn only when it has `data`, and the View gets the whole result as `selectedResult` |
   | `jsonData` | the View's structured payload, falling back to `data`; not shown to the agent |
   | `title` | the card's title |

   An answer with neither `message` nor `instructions` reaches the agent as "Done".
4. A thrown error becomes the tool's error result for the agent.

## The View {#view}

- **Discovery.** The browser asks `GET /api/plugins/runtime/list`, which answers
  `{ plugins: [{ name, version, toolName, description, assetBase }] }`.
- **Loading.**
  - For each plugin it imports `<assetBase>/dist/vue.js` and fetches `<assetBase>/dist/style.css`.
  - The asset route serves only files inside a plugin this server loaded.
- **Imports.**
  - The bare imports `vue` and `gui-chat-protocol/vue` resolve to the app's own copies through its
    import map.
  - Bundle every other dependency into `dist/vue.js`.
- **What it exports.** `dist/vue.js` exports one object named `plugin`, holding `toolDefinition` and
  `viewComponent` (the View). Either `export const plugin = { … }`, or a default export with a
  `plugin` property. Separate `toolDefinition` / `viewComponent` exports are not read.
- **Drawing.**
  - The View is drawn inside a **shadow root**, so `style.css` applies to the card only.
  - The View gets the result as the `selectedResult` prop. Read your payload from
    `selectedResult.data`.
- **`useRuntime()`** (from `gui-chat-protocol/vue`) gives the View:
  - `dispatch(args)`: calls **your own tool** again, through the same `POST /api/plugin/<toolName>`,
    and returns the handler's answer. Use a `kind` field in the arguments to tell a button's call
    from the agent's.
  - `pubsub.subscribe(event, handler)`: receives what your server side publishes. Use it to refresh
    every open tab after a change.
  - `locale`: the display language, for your own translation tables.
  - `openUrl(url)`: opens a link. Only allowed schemes are opened.

If the View fails to load, the browser console shows a `[plugins/runtime]` line, and the tool still
works for the agent.

## The runtime a factory gets {#runtime}

Every capability is scoped to your package:

| Capability | What it is |
|---|---|
| `files.data` | Your private, persistent folder, `<workspace>/data/plugins/<encodeURIComponent(name)>/`. MulmoClaude uses the same folder. |
| `files.config` | Your settings folder, `<workspace>/config/plugins/<encodeURIComponent(name)>/` |
| `files.artifacts` | The shared, user-browsable artifacts folder (not private) |
| `fetch(url, { timeoutMs, allowedHosts })` | `fetch` with a 30-second default deadline. `allowedHosts` refuses any other host. |
| `fetchJson(url, { parse })` | The same, as JSON. The result stays `unknown` unless `parse` narrows it. |
| `pubsub.publish(event, payload)` | Sent on `plugin:<name>:<event>` to the browser. Your View's `pubsub.subscribe(event)` receives it. |
| `log.debug / info / warn / error` | The server log, prefixed `[plugin/<name>]` |
| `locale` | The server's locale when it started (`LC_ALL` / `LC_MESSAGES` / `LANG`, else `en`) |

Do not read or write files while the factory itself runs, only inside the tool's handler: the
factory is called before the folders are ready. `createSerialLock()` from `gui-chat-protocol` runs
read-modify-write handlers one at a time.

## Let an agent build it with you {#skill}

The bundled skill `mulmoterminal-plugin-create` runs the whole loop below inside a cell. Press
**Make a plugin** in **Settings → Installed plugins**, or ask an agent to make a plugin. It asks what
the tool should do one question at a time, shows you the spec to approve, scaffolds it from the
template in the cell's directory, builds it, installs it into this workspace and tries it with you,
then repeats after every change.

When you ask it to share the plugin, it takes it the rest of the way, asking before each step that
creates or publishes anything:

- **As a GitHub release** — it makes the folder a git repository with its lockfile (showing you the
  files before the first commit), creates the
  GitHub repository (`gh repo create`, public or private as you choose), pushes a tag of the version,
  waits for the template's release workflow, and checks the release holds exactly one `.tgz`.
- **On npm** — you run `npm publish --access public` yourself (it asks for your login and a one-time
  code); the skill gives you the folder and the command, and checks `npm view` afterwards.

Either way it then installs the published plugin into your workspace the way others will
(`plugin add github:…` or the npm name), so you know the release installs, and gives you the text to
send: what to type in Settings → Installed plugins, and the `plugin add` command for MulmoTerminal and
MulmoClaude. For the next version it raises `version`, tags again, or has you publish again.

## The development loop today {#loop}

1. **Scaffold.**
   - Start from the template ([Start from the template](installed-plugins.html#write)).
   - It already has the two bundles, a sample that returns `data`, translations, and a release
     workflow.
2. **Build and pack.**

   ```bash
   yarn build && npm pack
   ```

3. **Install it, from the plugin's folder.**

   ```bash
   npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz --yes --cwd <workspace>
   ```

   Installing the same version again with new bytes replaces it, so you do not have to bump the
   version on every try.
4. **Wait a moment, then check** (no restart: the running server reads `plugins/` again).
   - The log has `[plugins/runtime] reloaded` and `loaded`.
   - `/api/plugins/runtime/list` names your tool.
   - Calling the tool in a **new** cell draws your card (an open page loads the new View by itself).
5. **Change and repeat** from step 2.

When it is ready, publish it to npm (`npm publish --access public`), or push a tag to make a GitHub
release: see [Publishing](installed-plugins.html#publish).

### When something does not show up

| Symptom | Look at |
|---|---|
| The tool is not in the agent's list | The server log's `[plugins/runtime]` lines. Is the entry in the ledger of the workspace the server was started with? Was the tool name already taken? Is the cell given the `plugins` group? |
| The tool runs but nothing is drawn | Does the answer have `data`? Does the browser console have a `[plugins/runtime]` line? |
| The card draws the wrong thing | The View reads `selectedResult.data`, not `selectedResult` itself. |
| Changes do not appear | Use a cell started after the change. Does the log have `[plugins/runtime] reloaded`? Does the browser console say a View did not load? |

## Not there yet {#not-yet}

- **Telling agents other than Claude Code about a change.** The server tells agents that hold its MCP
  change stream (`notifications/tools/list_changed`, which Claude Code listens for); others keep their
  tool list until restarted.
- **One version per name.** Installing a plugin replaces any other version of it.

## Related

- [Installed plugins](installed-plugins.html): installing, removing, data, troubleshooting
- MulmoClaude's runtime notes: [docs/plugin-runtime.md](https://github.com/receptron/mulmoclaude/blob/main/docs/plugin-runtime.md)
- The template generator: [`npx create-mulmoclaude-plugin`](https://www.npmjs.com/package/create-mulmoclaude-plugin) ([source](https://github.com/receptron/mulmoclaude/tree/main/packages/create-mulmoclaude-plugin))
