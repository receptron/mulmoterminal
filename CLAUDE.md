# CLAUDE.md — mulmoterminal

Working notes for AI coding agents in this repo. Human-facing docs (what it is,
install, features, full API/architecture) live in **README.md** — read it for
anything not covered here.

## Stack & package manager
- TypeScript. Web UI: **Vue 3 (Composition API)** + Vite (`src/`). Backend:
  **Express** + **node-pty** (`server/`). Shared code in `common/`. A clone runs the server source
  through **tsx**; the published package runs `build/` (from `yarn build`) under plain Node, and
  ships no `server/` or `common/` TypeScript — so a file the server reads at runtime must be in
  `files` or under `build/` (`bin/server-launch.js` decides which tree runs).
- Package manager: **yarn** (yarn.lock). Use `yarn add`; don't hand-edit package.json.

## Run after changes
- `yarn format` — Prettier. `.prettierignore` excludes `*.md`, so Markdown is not reformatted.
- `yarn lint` — ESLint. There are two scripts and they are not interchangeable: `lint` pairs
  `--cache-strategy metadata` with `--concurrency auto`, which is what makes an unchanged run cost
  0 workers (auto counts only the files whose cached result is stale, and it can only do that
  under `metadata`). `lint:ci` uses `content` and no workers, because `actions/checkout` rewrites
  every mtime — and `content` makes auto count ALL files, so the two together spawn workers that
  find nothing to do. Numbers in [`plans/perf-lint-ci-local-split.md`](plans/perf-lint-ci-local-split.md).
- `yarn typecheck` — one `vue-tsc -b <project>` per project the root `tsconfig.json` references (one
  `vue-tsc -b` over all five outgrew Node's default heap). It covers the whole repo: app, node, server, and the two spec ones — including the specs
  colocated under `server/` rather than in `test/`. Adding a project means adding it to
  both `tsconfig.json` and the `typecheck` script; `test/scripts/typecheck-projects.spec.ts` fails when they differ.
- `yarn build` — the same type check, `vite build`, then `scripts/build-server.mjs` compiles the server, `common/` and
  the local plugins' server modules into `build/` (#3677). It fails when a relative import in the output names no
  file, which is how a missing `.js` extension shows up: the type check resolves with `bundler` and does not require one.
- `yarn test` — **Vitest** (`test/**/*.spec.ts`). Mock external APIs; tests must run without API keys.
- `yarn dev` — server + Vite together (local development).

### Import a component at module scope, never inside a test

`await import("…/Foo.vue")` inside an `it` (or a helper an `it` awaits) pulls the component's
whole module graph through the transform, and **the first test to reach it is billed that time
against `testTimeout`**. On this repo that was 2132ms of loading against an 18ms mount — so the
file's first test looked 100x slower than its siblings, and on a loaded runner it was the one
that crossed 15s and went red (#1314). The test was never the slow part.

Load it once at module scope instead — `const Foo = (await import("…/Foo.vue")).default;`, a
top-level await, or a plain static import. Collection has no per-test budget, so the same work
costs nothing there.

The exception is a module that must be evaluated AFTER a non-hoisted mock: `vi.doMock` and
`vi.resetModules` only take effect on a later import, so those specs (`codeBlockCopy.spec.ts`,
several under `test/server/`) keep the import inside the test on purpose. `vi.mock` is hoisted
and needs no such thing.

## No emojis
**Never use emojis anywhere in this project** — UI, source comments, docs, changelog, commit
messages, skills, CLI output. Icons are **Material Symbols (outlined)**, self-hosted via the
`material-symbols` npm package: `<span class="material-symbols-outlined">icon_name</span>`.
A global rule in `src/style.css` gives them `font-size: inherit`, so size them on the parent.
GitHub destinations (repo, issues, pull requests, actions) are one exception: they use
GitHub's own Octicons through `GithubIcon.vue` (path data in `githubIcons.ts`), and a configured
`icon` can name one as `github:<name>`.
The npm logo (`NpmIcon.vue`) is the other, for an npm package page only.

- A header button in config (`server/config/header/header-config.ts`) takes **`icon`**, not `emoji`.
  The `emoji` field still exists for end-user configs and wins over `icon` when both are set —
  don't use it in anything this repo ships.
- Three deliberate exceptions, all functional. Don't "fix" them:
  - `server/session/pty/screen-rows.ts` — `/^\s*[❯›]\s/u` parses Claude Code's real terminal output.
  - `src/composables/useDynamicFavicon.ts` — the `❯` chevron drawn on canvas as the favicon mark.
  - `bin/mulmoterminal.js` — the CLI doctor's `✓ / ✗ / ○` (a terminal can't render an icon font).
- Compact status **notation** stays text, not icons: `⎇ main ●3 ↑2`, `●` unsaved dots, `−12` diff
  counts. Icons there are bigger and slower to scan.

## Never stop a tmux server you did not name by absolute path
You are almost certainly running INSIDE a MulmoTerminal cell, so the maintainer's live tmux server
(`-L mulmoterminal`) holds your own session and every other cell they have open. Killing it does
not crash the app: every cell drops back to its not-started screen, which reads as a MulmoTerminal
bug and has been chased as one.

When cleaning up a test server, only `tmux -S <absolute socket path> kill-server` (or
`kill-session`) is safe. Each of these has hit the live server:

- **`tmux kill-server` with no `-L`/`-S`** — inside a cell `$TMUX` names the live socket, and tmux
  uses it. `HOME=… tmux …` changes nothing: only MulmoTerminal derives its socket from HOME
  (`server/config/home-scope.ts`), the bare tmux client does not.
- **`TMUX_TMPDIR=<dir> tmux -L mulmoterminal …`** — when `<dir>` does not exist, tmux silently falls
  back to `/tmp/tmux-<uid>/`, where the live socket is.
- **`tmux -L mulmoterminal …`** in any form — that IS the live server's name.

To run a test server, use the `verify-mulmoterminal` skill (`.claude/skills/verify-mulmoterminal/`):
its helper starts one on a scratch `HOME`, computes the `-L mulmoterminal-<hash>` socket that server
creates, and stops only that socket and the launcher it started.

## Layout
- `server/` — backend (PTY sessions, config, agents, backends). Ships user-facing skills in `server/skills/`.
- `src/` — Vue web UI (App.vue, components, composables, router).
- `common/` — code shared by server and UI. **Both** `tsconfig.server.json` and
  `tsconfig.app.json` include it, so a value or wire type that BOTH sides decide from
  (a shared config, an `/api/*` response shape, an enum) belongs here — never mirrored
  into `server/` and `src/` with a "keep the two copies in sync" comment. When the two
  sides genuinely differ, share the common core and keep each side's extras local, with
  a test pinning the asymmetry (see `common/sourceExtensions.ts` + its spec).
- `bin/` — CLI entry (`npx mulmoterminal`, `claude-ollama`, …).
- `docs/` — Jekyll site; bilingual guide under `docs/guide/{en,ja}` (keep both in sync).
- `plans/` — design notes per change. `test/` — Vitest specs.

## Four surfaces open a file, and they are allowed different things

The right pane, the full-screen `/files` view, the document watcher and `presentDocument` do NOT
share a containment rule, and the difference is not about what each renders. **How far a surface
may reach is set by WHO chose the path**: a directory the user zoomed into is a narrower claim
than a path a browser put in a query string, which is narrower than a path an agent the user
launched asked for by name. `presentDocument` has no containment root at all, on purpose, and
says so in its own header; `backends/files/fileOps.ts` exists to do the opposite.

This is why the same `.md` renders differently in the right pane and at `/files`: only the right
pane can open it on the canvas, where the markdown plugin's view runs. The full-screen view falls
to the preview iframe, which is a `marked` of the server's own with none of the plugin's
renderers. Maths IS typeset there (#3017), as SVG by the server while it builds the document
(`server/files/previewMath.ts`), every element and attribute filtered against what MathJax writes
(`server/files/mathAttributes.ts`) since the server has no DOMPurify. A mermaid fence IS drawn there (#2991), but by the
preview's own nonce'd module script importing mermaid from this server
(`server/files/previewMermaid.ts`, `server/files/mermaidAssets.ts`) — the plugin's renderer is
never brought to that surface. Do not "fix" the sandbox to get there: the CSP does NOT block an
import made by a nonce'd script (the import inherits the nonce; measured in Chromium and WebKit).
What stops one from this opaque-origin document is CORS, which is why the asset route answers
with `Access-Control-Allow-Origin` and nothing in the policy changed.

So "make both surfaces render the same" is a containment decision before it is a rendering one.
Read [`docs/file-surfaces.md`](docs/file-surfaces.md) before moving a renderer between surfaces
or unifying two of them.

## The grid has three view modes — read before changing anything a cell renders

`TerminalGrid.vue` is ONE `.stage` in three CSS states: the **tiled grid** (`!zoomed`), the
**cockpit roster** (`zoomed && listMode`, the default when you enlarge) and the **filmstrip**
(`zoomed && !listMode`). There is one component instance per cell and it is never remounted — the
enlarged one is **teleported** out, and in roster mode the rest are parked off-screen but **still
live**. The roster row is not a `TerminalCell` at all; it is a separate template with its own
chrome. And the tiled grid shows one page of ≤9 while both zoomed modes show **every** cell.

So "collapse the cell to its header" is already shipped in one mode, needs a new layout mechanism
in another, and lands on a different component in the third. Work it out from
[`docs/grid-view-modes.md`](docs/grid-view-modes.md) rather than from the screen you happen to be
looking at.

A cell can also be teleported OUT of the grid entirely — into the pane under an open collection —
and a `<Teleport>` whose `to` changes while it is **disabled** keeps the old target, so re-enabling
it later moves the cell into a node that has left the document and it appears in no view at all.
The key carries the destination for that reason — which means the collection trip is the one place
a cell IS remounted, safe only because the terminal's slot is durable (a command cell has no session,
so it is never claimed). Fact 5 in the same document has the rest.

## MulmoClaude is the reference host — read it before wiring a shared package

**MulmoClaude's source is a sibling checkout at `../mulmoclaude`.** It drives the same
`@mulmoclaude/*` packages over the **same workspace on disk** (`~/mulmoclaude`), so for
anything those packages define, it is not "another app" — it is the existing answer.

Before writing or changing a host binding for a shared package (`@mulmoclaude/core`, the
collection / accounting / google / html / markdown plugins), **find its counterpart there
first** — `grep` the feature name under `../mulmoclaude/{server,src}`. Match it on:

- **`/api/*` route paths** — MulmoClaude keeps them in `src/config/apiRoutes.ts`; that file
  is the naming authority, not a guess from the plugin's JSDoc.
- **Which failures are HTTP status vs. a field on a 200.** Plugins route `!ok` and a
  successful body to different places in the UI, so this is behaviour, not style.
- **User-facing wording** for the same condition. Someone running both hosts must not get
  two different explanations for one setup problem.
- **Wire shapes**, including fields neither side reads yet.

Why this needs saying: we own **both** ends here — the Express route and the Vue binding
that calls it — so a divergent path or status is self-consistent and **works**. `typecheck`,
the specs, CI and the review bots all pass. Only a human comparing the two repos sees it.
In #907 the push route shipped as `/calendar/push` against MulmoClaude's `/calendar-push`,
green the whole way, and was caught only because someone pointed at `../mulmoclaude`.

`server/backends/collections/collections.ts` already requires this of the **on-disk** layout (so both
apps discover the same collection skills). The API surface needs it for the same reason and
had no rule until now.

Deliberate divergence is fine — say so in a comment with the reason, and flag it in the PR.

## A shared app is enforced by Firestore rules, not by this repo

`server/backends/sharedApp/` looks like the authority over a shared app and is not. Its checks run
on the author's machine only; what binds a stranger writing to Firestore directly is
`../mulmoserver/firestore.rules`, deployed by hand with no CI. So a guarantee added here alone is a
diagnostic — and a condition added to a rule is paid for by every request that evaluates it, which
on a shared path (`items` create/update) means every app using that path. The budget is 1000
expressions per request, so measure the paths a change lands on rather than the change.

Read [`docs/shared-app-principles.md`](docs/shared-app-principles.md) before adding a key, a view,
or an operation — it is the short list of invariants and where each one is actually held. The
decisions behind them are D1–D10 in `plans/feat-shareable-collections.md`; what is planned next is
[`plans/feat-shared-app-platform.md`](plans/feat-shared-app-platform.md).

## The GUI MCP has three server-id shapes, and they are not meant to match

The same tool is called `mcp__mt__presentChart` in a workspace cell,
`mcp__mulmoterminal-render__presentChart` in a project cell, and
`mcp__plugin_mulmoterminal_render__presentChart` in a muse cell. All three are current. The branch is
`carriesFullGuiMcp()` in `server/session/spawn/setup/mcp-config.ts`: the workspace / single view / cell-less chat
gets a **generated** `--mcp-config` carrying every tool under `GUI_SERVER_ID`; a project cell reaches
the tools its directory registered through the user's own `.mcp.json` under the per-group ids from
`toolGroupServerId()`. Both constants live in `common/toolGroups.ts`. A project cell is ALSO handed a
generated per-group config, under the SAME ids so the tool names do not change
(`server/session/spawn/setup/cell-mcp-groups.ts`), in two cases: a claude or codex cell gets the
always-on `render` group when its directory has not registered it (#3858, `common/alwaysOnToolGroups.ts`),
on a url marked `?alwaysOn=1` that withholds `presentBrep` (it runs agent-written JavaScript unsandboxed
in the server, which only a folder that switched render on has accepted); and a cell on a second login
(`accounts`), whose own `.claude.json` has none of the launcher's switches, gets the directory's groups.

**Ask that predicate from every new spawn path that starts an AGENT.** It is deliberately
agent-agnostic: claude cells and codex cells both consult it, so two terminals in the workspace reach
the same tools however they were started. It sat in `spawn-claude.ts` while claude was the only
caller, and the drift that produced — a codex cell silently getting less than the cell beside it —
is exactly what a new path re-creates by not asking.

**A launcher chip is not one of those paths, and must never become one.** A chip runs the user's
command line **verbatim, and nothing in this repo parses it**. There is no launcher command parser —
if you are looking for one, it was deleted, not moved. Concretely: no flags are inserted, no MCP is
attached, `handleLaunchConnection` passes `worktreeLimited: false` unconditionally, and
`spawnLauncherPty` records `agent: "shell"` whatever the command names.

It was not always so — a chip whose command was `claude` or `codex` was rewritten for parity with
the cell (#1040, #1358), and a command starting with the word `codex` was held to the worktree limit
(#1207, #1208). All of it was removed deliberately: a chip that silently runs something other than
what it says is what made the chips and the Agent Picker impossible to tell apart, and every one of
those behaviours rested on guessing at text the user wrote.

**A CUSTOM AGENT is the other side of that line, and it works because it is DECLARED.** A
`customAgents` entry in the global config (`common/customAgents.ts`) is an Agent Picker option whose
`command` the user writes — `ollama launch claude --model … --` — and Claude Code's whole argv is
appended to it, so the session resumes, reports cost, and gets the GUI tools. The reason that is not
the banned guessing above: the entry carries `agent: "claude"`, saying which CLI's arguments to
append. It is required, and an entry omitting it is dropped on load. Nothing reads the command text
to decide anything. Adding a second value to `CUSTOM_AGENT_KINDS` means teaching the spawn to build
THAT agent's argv — it is not a label.

So do not re-add a recogniser, however narrow, and do not "restore" the worktree limit for chips —
that hole is known and accepted (a `codex` chip can occupy a worktree twice). A chip that wants GUI
tools asks for them in the flags the user writes. Agent behaviour belongs to the Agent Picker.

**Muse is the third shape and the one that breaks the pattern.** It reads neither a flag nor a file
in the directory: MCP servers are declared by an installed PLUGIN (`server/agents/muse/muse-mcp.ts`), and
`muse plugins install` records one PER MACHINE — `--scope project` writes nothing into the project.
So the registration cannot express "this directory gets render", and two things follow that nothing
else here does:

- a plugin MCP server is started with a **curated environment** — measured at 16 variables, all of
  muse's own — so `guiMcpEnv` does not reach it and neither does an `env` block in the manifest.
  The group and the port are argv; the SESSION is asked for, by walking the bridge's process tree
  back to a tmux pane whose name is the session id (`server/session/bridge-session.ts`).
- the four servers are registered for every session, and the ones a session is not entitled to
  serve an EMPTY toolset rather than failing. Erroring would show three broken servers in a cell
  that switched one group on.

Do not "fix" that by trying to install per directory, and do not add an env var for the bridge —
both were tried, and both fail silently by serving zero tools.

**Cursor is the fourth shape, and it is half of two others — which is the part to remember.** It
reads `.cursor/mcp.json` in the working directory, as agy does, so the writer
(`server/agents/cursor/cursor-mcp.ts`) looks like agy's. But cursor starts that MCP server on a **curated
environment**, exactly as muse's plugin host does, so the mechanism agy's entry leans on — the bridge
inheriting the agent's `guiMcpEnv` — does not happen: the group and the port go in the entry's
**argv**, and the SESSION is resolved through `/api/mcp-resolve` by walking the process tree
(`server/session/bridge-session.ts`, whose resolvable-agent list cursor joins). Writing the file and
reading the format tells you none of this; it was found by running a turn and watching the bridge
refuse with *"the mulmoterminal port is not set"*. **So ask what an agent's MCP CHILD inherits, not
only where the agent reads its config.**

And cursor adds a step no other agent has: **it will not load a server it has not APPROVED, and an
unapproved one is silently absent** rather than prompted for. Approval lives per project in
`~/.cursor/projects/<slug>/mcp-approvals.json` keyed by a HASH of the entry, so it invalidates
whenever the entry changes — which is why `cursor-agent mcp enable <id>` runs on every spawn instead
of once. Do not reach for `--approve-mcps`: it also approves, and persists, every server the user
deliberately left unapproved.

The ids differ in **who owns them**, which is what decides whether a rename is free:

- `GUI_SERVER_ID` (`mt`) — regenerated on every spawn, written to no file a user keeps. Ours. It is
  short because the client repeats it on **every tool name** (`mcp__<id>__`, or codex's
  `mcp-<id>-` with `-` rewritten to `_`), so the id is paid per tool, per listing, per session.
- muse's per-group ids (`render`, `data`, …) — **ours, inside a manifest we generate**, and short
  for `GUI_SERVER_ID`'s reason: muse builds the tool name out of the plugin id AND the capability
  id, so `mulmoterminal-render` inside a `mulmoterminal` plugin would say our name twice in every
  tool name. Free to rename, and a rename re-registers itself on the next spawn.
- `toolGroupServerId()` (`mulmoterminal-render`, …) — **keys in config files users wrote**, read
  back by the launcher's per-group switch, documented in the setup guide. Renaming these breaks
  working setups with no error anywhere; it needs a migration over existing per-folder configs.

So: do not "fix" the inconsistency by unifying them, and do not shorten a group id. If a rename is
genuinely wanted, it is a migration, not an edit. When you add an id for a NEW single-view-style
server, add the old one to `LEGACY_GUI_SERVER_IDS` — the reserved-id list and the Antigravity config
merge recognise our own past output by it, and dropping it strands an entry on someone's disk.

## "Can we support <some other CLI>?" is a matrix, not a yes/no

Seven agent CLIs are hosted today and they answer that question seven different ways. Claude drives
the working/waiting dots and the attention sound from its hooks; **cursor drives both dots but not
the sound for input** — its `stop` hook ends the turn, and nothing reports being blocked; codex drives
both from two sources — the rollout for turns and a `PermissionRequest` hook for its approval dialog;
copilot drives the **working half only**, because the event that looks like "blocked" (`permissionRequest`) fires on every tool call
whether or not anyone is asked, which is cursor's `beforeShellExecution` trap as well; agy drives
both dots from a hook file in the directory (`.agents/hooks.json`), again with nothing for input;
grok and muse drive neither — and for them that is a missing WIRE, not a missing
record, since this repo already parses their own per-turn logs for the token badges (on a badge poll,
though, not on a live tail: the tail is part of what a status wire would still have to add). Cursor
inverts that pair: its status is wired and its counts come from the same hook, because it writes them
to NO file — so its badge is folded in memory (`server/agents/cursor/cursor-usage.ts`) and a restart starts
the count again. Launching a CLI in a PTY is the cheap
part; the notification, the resume, the GUI panel and the token badge are separate capabilities,
each with its own precondition on what that CLI exposes.

[`docs/agent-capability-matrix.md`](docs/agent-capability-matrix.md) is the inventory: what each
capability requires of a candidate binary, how all seven current agents answer it, the probe list to
run against a new one, and the file set an addition touches. Read it before answering a request
like #2055, and **update it when an eighth agent lands** — several of the lists it names are
`Record<TerminalAgent, …>` so that a new agent is a type error rather than a silent omission, and
this file is where the non-typed half of that promise lives.

## Bundled skills
`server/skills/` ships skills to end users; they are mirrored to `~/.claude/skills/` (and also to
`$CLAUDE_CONFIG_DIR/skills/` when that is set) and the Codex skills root. **`BUNDLED_SKILL_NAMES` in `common/bundledSkills.ts` is what ships them** — adding a
directory is not enough, and a directory nobody lists is copied nowhere with no error anywhere (a
spec pins the two together). It is in `common/` because the UI names skills too: each Settings
section a skill can write ends in a `SkillLaunchButton`, whose `skill` prop is a `BundledSkillName`,
so a slug naming nothing that ships is a type error rather than an agent that can't find it.

`mulmoterminal-config` is the **entry point**: it routes to the skill that owns an area, and it
reports on how things are configured now. The writing skills are `mulmoterminal-dirs` (per-project
colours, grid/launcher order, name, font size), `-theme` (custom global colour schemes), `-header`
(buttons/chips), `-keys` (keymap, copy-on-select, Enter), `-model` (providers, custom agents, accounts), `-notify` (sounds,
push). Plus `mulmoterminal-bug-report`, `mulmoterminal-decisions`, `mulmoterminal-data-analysis` (CSV to spreadsheet and charts) `mulmoterminal-data-import` (finds public statistics, a Japanese company's annual report or public record (gBizINFO), a Japanese corporation's registered facts and history (corporate numbers), or a Bank of Japan or FRED time series or a US-listed company's annual figures (SEC EDGAR) through `importData`, the user picks the table, report, company or series, shown with its source credited) `mulmoterminal-analysis-guide` (takes someone new to analysis from a worry to a checkable question, hands the computing to data-analysis, and explains the result with a check for over-claiming) `mulmoterminal-video-edit` (cuts, subtitles and telops with ffmpeg) `mulmoterminal-html-plan` (a plan as an HTML page the user decides on, sent back as their next message) and `mulmoterminal-library` (promotes a Library conversation to a memory, rule, plan, issue or skill, or an instruction typed again and again to a rule or skill, or proposes how to tidy one project's memory, after the user approves) and `mulmoterminal-issue-to-merge` (takes an issue through questions, implementation, another session's review rounds via `requestReview`, and the merge) and `mulmoterminal-dispatch-issues` (hands several named issues to implementers that run in parallel through `startIssueSession`, and starts the next as each finishes) and `mulmoterminal-review` (what a reviewer in that loop follows by default: one complete round, every finding with its severity and every site, a verdict line naming the head) and `mulmoterminal-skill-eval` (drafts the test tasks a skill evaluation runs, saved under `~/.mulmoterminal/skill-evals/` after the user approves) and `mulmoterminal-plugin-create` (asks what a plugin should do one question at a time, then scaffolds it from `create-mulmoclaude-plugin`, builds, installs and tries it in this workspace) and `mulmoterminal-repo-report` (what a GitHub repository is waiting for, whose turn it is and where its bugs gather, computed by the `collect.mjs` it ships and explained by the agent; started from Insights) and `mulmoterminal-request` (splits what the user wrote in the Overview's request box into issues and queues them, asking through `askUser`) and `mulmoterminal-release-prep` (prepares a repository's next release and asks the user before it goes out; started by the server for a repository that declares `release`) and `mulmoterminal-app` (calls an app the user names, through `mulmoterminal app`, when the cell was not handed it as a tool).

**A setting belongs to exactly one skill.** When you add or change a config key, update that
skill — not the router, which must stay a table of contents. #1097 is the cautionary tale: it
changed what `orderPriority` does, README and both guides were updated, and the one 558-line
monolith that also documented it was missed.

**A skill with a Settings section is launched from it, not just named in prose.** `-header` and
`-model` have no section and so have no button. Give a new writing skill one, and say in the
section's own copy what the skill does that the controls above it can't — a button that looks like
a slower way to do what the UI already does is not pressed.

## Hold the Windows jobs while review rounds are pushing

Every push to a pull request queues Windows jobs, and most of those pushes are superseded by the next
review round. The `in-review` label holds them back (`.github/workflows/windows-pr.yaml`):

- **Starting a review loop**: once `gh pr checks <N>` lists the PR's checks, run
  `gh pr edit <N> --add-label in-review`. Not `gh pr create --label`: the two events race, and when the
  one without the label starts last, the Windows jobs run anyway. The check "Windows held by the
  in-review label" is then red on purpose — it is not a finding to fix.
- **At the LGTM**: `gh pr edit <N> --remove-label in-review`. The Windows jobs start on that head without a
  new push, and the merge does not wait for them (see the next section). One that fails after the merge
  still needs a fix, in a new pull request.
- **Never merge with the label on**: the Windows jobs would never run for that pull request.
- Leave the label out when the change is about Windows (paths, spawning, `fs.watch`), so each round sees it.

## Merging a pull request without asking

The maintainer has agreed in advance to the merge of a pull request you opened yourself, when all of these hold (#4210):

- **The head you merge is the head that was reviewed**: it has an LGTM and nothing was pushed after it. A merge of `main`
  is a push too. Pass that commit: `gh pr merge <PR> --merge --match-head-commit <sha>`.
- **CI passed on that head.** Do not wait for the Windows jobs (`test_windows`, `package-smoke (windows-latest)`) or for
  macOS, which pull requests do not run: the daily runs cover both. One that has already failed counts as a failure.
- **Nothing under "Items to Confirm / Review" is waiting for a person's decision.** An item that only tells the reader
  something does not hold the merge.

**Always ask first**, whatever the review said, for a release, a data migration, a change to authentication or
permissions, and a change to Firestore rules. When it is not clear whether a change is one of these, ask.

## Publishing a release

`/publish` drives the mechanics (bump, tag, npm, GitHub release). Four things are this repo's own.
The first two are easy to skip because the release still "works" without them; the last two are the
ones a spec will stop you on:

**1. `docs/ChangeLog.md`** — English, newest-first, the same per-PR detail as the GitHub release.
It records **what changed and why**.

**2. A dated setup guide, `docs/guide/{en,ja}/v<version>.md`** — for the person who wants a new
feature **the day it ships**. The changelog explains what changed; it does not tell anyone how to
turn a thing on, and for something like `keymap` there is otherwise nowhere to look. Write the
procedure: open this file, paste this, restart what, how to tell it worked, what breaks on a Mac.

- **This page IS the release note users read.** After an upgrade the app opens it in a What's new
  dialog (`server/whatsNew/`), in the UI language. So write it for someone who has never read the
  docs: where to click, what they will see, what each word means — not the changelog's PR-speak.
  - **Sort everything under three fixed headings**, present even when a section is "nothing":
    `## New features` / `## What looks different` / `## Under the hood` and
    `## 新機能` / `## 画面の変化` / `## 見えない変化`. New features say how to try them; UI changes say
    what moved and where; invisible changes say what a user might notice (speed, a fix, a changed
    default) and that nothing needs doing.
  - **Cover every user-facing changelog entry**, and mention its PR as `#1234` (a link is fine).
    `test/docs/release-guides.spec.ts` fails when a page after 7.1.0 lacks a heading or a PR.
  - The dialog loads the page's images from the published site, so a screenshot must be committed
    and published by the time the release is installed.
- **Both languages**, and `nav_order` must be a **unique** sequence running **newest release
  first** — ordered by release date, not by version number sorted as text, so 1.11.1 sits above
  1.11.0. **`nav_order` DESCENDS as the version rises**: the oldest release page is `10000000`,
  and a new release takes **one less than the current smallest**. So shipping a release is
  **one new file per language and nothing else moves** — no renumbering.
  Find the number by enumerating, never by memory:
  `grep -h '^nav_order' docs/guide/en/v*.md | awk '{print $2}' | sort -n | head -1` (sorting the whole
  line instead compares `nav_order:` as text and returns `10000000`, the oldest page).
- **The page goes under the ChangeLog category** of its language's side menu: `parent: ChangeLog`
  and `grand_parent: English` (or `日本語`). Copied from an old page it already is;
  `test/docs/guide-nav.spec.ts` fails a page left at the top of the language.
  The old scheme counted UP from 1001 with the newest at the top, which meant every release
  renumbered all fifty pages in both languages.
  **The starting point is huge on purpose.** The reference guide keeps the small numbers (1–17),
  and counting down from anything near them would eventually reach them — which is not
  hypothetical: the guide had reached `claude-ollama` = 14 and `glossary` = 15 while releases
  started at 14, and just-the-docs breaks a tie by title, so the sidebar quietly read
  4.5.0 / glossary / 4.4.0 with nothing erroring. At `10000000` the two ranges cannot meet.
  When renumbering anyway, **enumerate `docs/guide/*/v*.md` rather than typing the list out**:
  a hand-typed list has silently dropped a page, and the check written from the same list agreed
  with it, so nothing caught the duplicate until review did.
- **State the date in the first line and call it a snapshot.** These pages *will* go stale — that
  is accepted, and the date is what makes a stale one readable rather than misleading. Never
  edit an old one to match new behaviour; write the next version's page instead.
- **Link out to the living guide from every section.** The dated page holds the procedure, the
  guide holds the reference — do not duplicate the reference.
- A fix-only release still gets a page: "nothing to configure", what was broken, and **how to
  tell you have the fix**. That is what an upgrader actually wants to know.
- **Link it from the changelog entry** (a `> **Setup guide:**` blockquote line right under the
  heading — the old convention used a book emoji, dropped per **No emojis** above). Before this
  existed the changelog had one link into the guide in 717 lines, which is why nobody found the
  manual.
- **Point the guide index at the new page.** `docs/guide/{en,ja}/index.md` opens with a
  `> 🆕` banner naming the newest release. Adding a version page does not update it, and nothing
  fails when it goes stale — it sat on 2.0.0 through four releases, so the front door advertised
  a version nobody was running.
- **Verify before committing**: every internal link resolves to a real page *and anchor*, and any
  config sample is run through its real validator — a bad `keymap` sample stops a reader's server
  from starting.
- **Anything the user SEES gets a screenshot.** A colour, a new panel, a pane opening somewhere —
  prose describing where a stripe appears is worse than the stripe. Existing images live in
  `docs/guide/images/`, referenced `../images/foo.png`; name a release's own `v<version>-<thing>.png`.
  Capture with Playwright against a real running server (`deviceScaleFactor: 2`, then downscale —
  the repo's images run 60KB–840KB). Three traps, each of which cost a retake:
  - **Screenshots leak the maintainer's directories.** Settings' Directory-settings list, the
    launcher chips and the cockpit roster all show real paths. Run the capture with `HOME` pointed
    at a scratch dir holding its own `.mulmoterminal/config.json` (`cwdPresets`, `launchers`), so
    **the live config is never touched** and only chosen directories appear. Ask which paths may
    be shown before publishing any. That `HOME` also gets its own tmux server and drop directory
    (`server/config/home-scope.ts`), so the capture server never touches the live sessions.
  - **A short shell prompt has to be arranged.** The demo `HOME` needs its own `.zshrc`
    (`PROMPT='%1~ $ '`), and tmux will re-attach an OLD shell that predates it — use a directory
    that has no session yet, or the prompt in the shot is not the one configured.
  - **Never guess where a terminal link is.** Hover across the row and take the x range where the
    computed `cursor` becomes `pointer`; a coordinate estimated from the image is off by enough to
    click nothing (and a click that silently misses looks exactly like a broken feature).

**3. `docs/facts.json`** — the machine-readable copy of what this package is, read by tools rather
than people, so a stale field is a wrong answer nobody can see is wrong. Unlike 1 and 2 this one is
**enforced**: a spec pins its `version` and `requires.node` to `package.json`, so the bump belongs
in the same commit and `yarn test` goes red until it is there. Leave `updated` alone — it means
"when a human last read this file against reality", not "when it was last touched". Nothing checked
any of it until #1988, and the version had sat on 4.4.0 for twelve releases.

**4. The feature list, `docs/guide/{en,ja}/feature-list.md`** — what the product can do now, briefly,
grouped by area (#2818). It is what an introduction, a post or a comparison is written from, so a
release that leaves it behind makes every later one wrong. Add the release's user-visible additions
(not fixes) to their area — folding them into an existing line when they extend it — drop anything the
release removed, and move `as_of:` in the front matter to the new version, in both languages. Lines
carry **no release versions**: the reader wants what it does, and the ChangeLog already says when.
**Enforced**: a spec pins `as_of` to `package.json` and refuses a `(vX.Y.Z)` on the page.

**Users read this page inside the app** — Settings → Help → Feature list renders the bundled file
(#3809) — so it is how someone finds a feature they never stumbled on. Before tagging, check it:

- every release's new user-visible feature has a line, and anything renamed in the UI is renamed here;
- it reads right in the app: open that tab (Japanese and English) on the release build and skim it.
  `test/docs/guide-pages-in-app.spec.ts` converts both pages, and every release guide, as the app
  does and fails on Jekyll or Liquid syntax (`{: ...}`, `{{ }}`) or a relative link the conversion
  would leave, but not on wording.

## Filing issues
- Before filing a **bug / "broken" / "weird behaviour"** issue about MulmoTerminal, run the
  **`mulmoterminal-bug-report`** skill first: it checks whether the behaviour is actually
  config or by-design (reading the real config/schema/version), searches existing issues, and
  only files what survives — with env/repro masked.
- This gate is for bug reports. Pure feature requests / enhancements don't need it.
