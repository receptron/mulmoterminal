# Changelog

Release notes for MulmoTerminal, mirrored from the [GitHub Releases](https://github.com/receptron/mulmoterminal/releases). Newest first. Versions before `0.6.0` are on GitHub Releases only.

This file records **what changed and why**. For **how to actually use** a new feature, a release may also ship a dated setup guide — linked at the top of its entry, and written as a snapshot of that moment. The living reference is always the [guide](https://receptron.github.io/mulmoterminal/).

## Unreleased

Entries here are folded into the next release's heading when it ships.

## mulmoterminal@15.14.0 — 2026-12-05

> **Setup guide:** [15.14.0 — Slides are drawn with the MulmoCast deck 3 layouts](https://receptron.github.io/mulmoterminal/guide/en/v15.14.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.14.0.html))

### Deps: the MulmoCast deck 3 family

- [#3865](https://github.com/receptron/mulmoterminal/pull/3865) — `@mulmocast/deck` ^3.0.0, `@mulmocast/beat-editor` ^2.0.0, `@mulmocast/types` and `mulmocast` ^2.25.0, deduplicated to one copy each in `yarn.lock`; the deck 2 / beat-editor 1 / mulmocast 2.24 entries and what only they pulled in are gone. No source changes: every name `@mulmoclaude/mulmoscript-plugin` imports from them still exists. Plan: `plans/deps-deck-3.md`.
- [#3868](https://github.com/receptron/mulmoterminal/pull/3868) — `@mulmoclaude/mulmoscript-plugin` ^8.0.0, the plugin's deck-3 major. It peers deck ^3 / beat-editor ^2 / types and `mulmocast` ^2.25, so the install-time peer warnings that 7.1.1 raised against the versions above are gone. Its prebuilt sheet is built from beat-editor 2, so the storyboard's Edit tab, which renders in the plugin's shadow root and is styled only by that sheet, now has deck 3's classes: a `timeline` slide's track runs through its dots (`top-[19px]`) and `columns` cards are equal height. The plugin's JavaScript and type declarations are unchanged from 7.1.1, so no source changes.

## mulmoterminal@15.13.1 — 2026-12-05

> **Setup guide:** [15.13.1 — A conversation moved to the background no longer empties the cell](https://receptron.github.io/mulmoterminal/guide/en/v15.13.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.13.1.html))

### Server: keep reading the pre-fork conversation until the fork has a turn (#3860)

- [#3862](https://github.com/receptron/mulmoterminal/pull/3862) — a SessionStart `fork` (← moves the conversation to the background) re-pointed the cell's cleared mark at the forked id at once (#3538), but the forked transcript is metadata only (`ai-title`, `agent-name`) until the fork's first turn copies the pre-fork history into it. The activity timeline, conversation pane, header reply, prompts pane and the restart's `--resume` therefore read an empty file. The mark now records `forkedFrom` (what `transcriptIdOf` returned when the fork arrived), persisted and shape-checked like `claudeId`. `currentTranscriptId()` returns it while the forked transcript has no `user`/`assistant` record, decided by a bounded head read (`server/session/transcript/fork-conversation.ts`, `fork-conversation-read.ts`) whose positive answer is cached per file. The restart (`ws-routes.ts`) resumes `transcriptIdOf()`, the prompts pane reads the same id (`promptHistoryId()`), and a `/resume` back to `forkedFrom` is a new move, `unfollow`, which restores the mark without drawing a new boundary. `writeMark` keeps the stored cwd when a hook names none, and the boot prune counts `forkedFrom` as a named transcript. FAQ (en, ja) notes the window before the fork's first turn. Reported in #3860.

## mulmoterminal@15.13.0 — 2026-12-04

> **Setup guide:** [15.13.0 — Claude and Codex can draw on the Canvas in any folder](https://receptron.github.io/mulmoterminal/guide/en/v15.13.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.13.0.html))

### Server / UI: the render tool group is always on for claude and codex project cells (#3858)

- [#3859](https://github.com/receptron/mulmoterminal/pull/3859) — a project (grid) cell got GUI tools only from its directory's own registration (`claude mcp add -s local`, written by the launcher's switches), so a folder never switched on gave the agent no Canvas, and a switch reached only cells started after it. Claude and codex cells are now handed the `render` group at every spawn, under the same `mulmoterminal-render` server id, as a generated `--mcp-config` (claude) or `-c mcp_servers.*` overrides (codex); nothing is written to `~/.claude.json`. Claude on the default login reads the registration itself and is handed `render` only when it is not registered, so one id is never configured twice; codex and claude on a second login (#2215) get the registered groups plus `render`. The rule is the pure `common/alwaysOnToolGroups.ts`, asked through `server/session/spawn/setup/cell-mcp-groups.ts` (formerly `accounts/account-mcp.ts`). `presentBrep`, which runs agent-written JavaScript in the server process without a sandbox, is withheld from the always-on part: such a url carries `?alwaysOn=1`, and the group route leaves the tool out of `tools/list` and refuses it on `tools/call`; a registered `render` serves it as before. The launch form keeps the render switch for claude and codex with an "always on · tick to add presentBrep" note. Copilot, agy, grok, muse and cursor are unchanged.

### Docs: installing a plugin from a GitHub release, by example

- [#3857](https://github.com/receptron/mulmoterminal/pull/3857) — the installed-plugins guide (en, ja) walks through installing [gui-chat-plugin-pdf](https://github.com/michiof/gui-chat-plugin-pdf) from its GitHub release with `mulmoterminal plugin add github:michiof/gui-chat-plugin-pdf#v0.1.0`.

## mulmoterminal@15.12.2 — 2026-12-04

> **Setup guide:** [15.12.2 — An enlarged cell shows a question at its full width](https://receptron.github.io/mulmoterminal/guide/en/v15.12.2.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.12.2.html))

### Server: a turn stopped on a dialog applies a held width at once (#3848)

- [#3854](https://github.com/receptron/mulmoterminal/pull/3854) — while a session's agent is in a turn, a new cell width is held so a mid-reply SIGWINCH adds no extra screen copy to the tmux history (#2943). A turn stopped on AskUserQuestion or a permission dialog still counted as working, so enlarging the cell to answer it left the pane at the old width and the choices rendered cut or overlapping until the turn ended. A width is now held only while the session is working and not blocked on a dialog (`holdsWidth` in `server/session/pty/held-width.ts`; blocked is `waiting` under the dialog label, the same split as the UI's `activityStatus`). The lifecycle releases a held width on the edge where that stops: the turn's end, or a dialog opening mid-turn. A `waiting` under another label (an unread mark) still holds. Reported in #3848; the time-limit / manual-button follow-up (#3855) was closed as not planned.

## mulmoterminal@15.12.1 — 2026-12-04

> **Setup guide:** [15.12.1 — Typing no longer waits while a list asks tmux](https://receptron.github.io/mulmoterminal/guide/en/v15.12.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.12.1.html))

### Server: request paths ask tmux asynchronously (#3851)

- [#3852](https://github.com/receptron/mulmoterminal/pull/3852) — the session lists, the occupancy check, the worktree list and cleanup, the worktree session limit, the surviving-sessions list, the remote host session list and the manual cleanup route read tmux through `tmuxAttachedCounts()` / `tmuxListSessionIds()` / `tmuxSessionActivity()`, which run `spawnSync`, so every input frame for every cell waited one tmux round trip while such a request was answered. On Windows with psmux, where starting `tmux.exe` is slow (more so with real-time antivirus), that showed as typing lag across all cells. Async twins (`tmuxAttachedCountsAsync`, `tmuxSessionActivityAsync`, `tmuxListSessionIdsAsync`) now answer those requests, independent reads run together, `runningSessionKeys()` / `survivorSnapshot()` are async, and `POST /api/tmux/cleanup-orphans` runs `sweepIdleSessionsAsync` (the same decision, its reads async). The sync forms remain for the boot report and the boot / timer sweep, which answer no request. Response shapes are unchanged. Reported in #3851.

## mulmoterminal@15.12.0 — 2026-12-04

> **Setup guide:** [15.12.0 — Office goes back to a document's conversation, and the cell order survives a restart](https://receptron.github.io/mulmoterminal/guide/en/v15.12.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.12.0.html))

### Office: a document's conversation closes by time or size

- [#3844](https://github.com/receptron/mulmoterminal/pull/3844) — opening a MulmoOffice document goes back to the conversation about it that is still open: brought to the front when it is on screen, resumed in a cell of its own when it is not (before, a new empty conversation was started). A conversation is closed once nothing has been written in it for 12 hours, or once its transcript is larger than 2 MB, and never in the middle of a turn (`officeConversationClosed`, `OFFICE_CONVERSATION_IDLE_MS` and `OFFICE_CONVERSATION_MAX_BYTES` in `common/officeDocuments.ts`; the transcript's size stands in for the context's). Opening the document then starts a new conversation, which begins from the note the closed one left (#3792), and the closed one's cell is closed through the grid, so its session ends and it can be resumed from the list of chats. Decided when the document is opened, not by a timer. Only a Claude conversation that ran in the workspace is gone back to; one held by another window is not taken. `GET /api/office/documents/:id/conversations`.

### Grid: a `statusChangedAt` order survives a restart (#3846)

- [#3849](https://github.com/receptron/mulmoterminal/pull/3849) — `activity-state.json` kept only working and waiting sessions, so every idle cell came back from a restart with no time, counted as the oldest under a `statusChangedAt` key, and fell to the manual order; a `done` cell turns idle as soon as it is viewed, so most cells did. `buildActivitySnapshot` now also keeps an idle session whose change time is known, and hydration (which already restored the file's `at`) gives it back. `boundIdleActivity` keeps only the newest `IDLE_ACTIVITY_KEEP_MAX` idle entries after the merge, since a reap does not persist; working and waiting entries are never dropped. The ordering guide (en/ja) and the `mulmoterminal-dirs` skill say so. Reported in #3846.

### Docs

- [#3847](https://github.com/receptron/mulmoterminal/pull/3847) — the changelog entry for #3844.

## mulmoterminal@15.11.0 — 2026-12-04

> **Setup guide:** [15.11.0 — Open a photo or a video in its app, from the file tree](https://receptron.github.io/mulmoterminal/guide/en/v15.11.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.11.0.html))

### Open a file in an app from the file tree (#3838, #3840, #3841)

- [#3839](https://github.com/receptron/mulmoterminal/pull/3839) — a local plugin's `definition.js` may export `OPENS_FILES` (`common/opensFiles.ts`: lower-case extensions, the `pathArgument` the absolute path goes in, fixed `arguments`), a MulmoTerminal extension that `gui-chat-protocol` and MulmoClaude never read. The server checks it when it loads the plugin: the shape, values JSON can carry, every argument named by the tool, the path argument typed as a string, and every required argument supplied. A declaration that fails is logged and dropped, and the tool is still offered. The declaration travels on `/api/apps` and `/api/tools` summaries. The Files pane's row menu offers **Open in <app>** on a file the app declares, when a cell's Canvas is beside the pane and the root is on this machine. Picking it calls `/api/apps/call` for that cell and opens its Canvas only if the pane is still beside it. `retouchPhoto` declares JPEG, PNG, WebP, AVIF, GIF and BMP. The Apps list's call moved to `src/utils/callApp.ts`.
- [#3843](https://github.com/receptron/mulmoterminal/pull/3843) — `editVideo` no longer requires `clips`. Omitted, they mean the whole video: the server stands in one clip `0 → MAX_TIME_S` and marks the card `wholeVideo`. The card replaces only that stand-in with the length its player reads, keeps it, and rewrites the stand-in in every undo step (`mapHistory` in the editor kit), so Undo never reaches it and text added while loading stays undoable. Back to the agent's version returns the measured clip. `editVideo` declares MP4, WebM and MOV.
- [#3842](https://github.com/receptron/mulmoterminal/pull/3842) — the preview of a non-text file offers the same **Open in <app>** buttons beside **Open in OS**, built by the same `openWithAppActions` as the row menu. Both now refuse a path that is not absolute, such as an outside file opened as `~/…`, since the app runs on the server and does not expand `~`.

### Shared apps: seats left in the preview (receptron/sharedapp#143)

- [#3836](https://github.com/receptron/mulmoterminal/pull/3836) — `@receptron/sharedapp` `^0.53.0`. The author's preview and the headless run hand each page the `seats` left in its capacity collections, read from the collection counters with each preview read and re-read when the record stream reports a counter moving, as MulmoServer does for published pages.

### CI and maintenance

- [#3837](https://github.com/receptron/mulmoterminal/pull/3837) — on a docs-only pull request, the ubuntu test leg runs only the specs listed in `test/docs-reading-specs.txt`. A global setup file traces which docs files each spec reads, and fails an unlisted reader.
- [#3834](https://github.com/receptron/mulmoterminal/pull/3834) — the Office start-card screenshot for the 15.10.0 setup guide, in both languages.
- [#3833](https://github.com/receptron/mulmoterminal/pull/3833) — `src/composables/pluginRuntime.ts` leaves the `consistent-type-assertions` allowlist; it has used no assertion since gui-chat-protocol 2.x.

## mulmoterminal@15.10.0 — 2026-12-03

> **Setup guide:** [15.10.0 — Mulmo Apps, from making to sharing, and Office picks up where you left off](https://receptron.github.io/mulmoterminal/guide/en/v15.10.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.10.0.html))

### Mulmo Apps: introduce, share, install by URL (#3820, #3822, #3829)

- [#3821](https://github.com/receptron/mulmoterminal/pull/3821) — a guide page, `docs/guide/{en,ja}/mulmo-apps.md`, introduces Mulmo Apps (a tool plus a view; still "plugins" in commands and Settings), MulmoKit's three parts (`gui-chat-protocol`, `create-mulmoclaude-plugin`, `@mulmoclaude/core`), the bundled apps, and how to use, install, and make and share one, pointing to the existing plugin pages for detail. Glossary entry `#mulmo-app`; the installed-plugins and plugin-development pages move down one in the menu.
- [#3823](https://github.com/receptron/mulmoterminal/pull/3823) — the bundled `mulmoterminal-plugin-create` skill's last step takes the plugin to other people: as a GitHub release (repository created with the visibility the user picks, lockfile committed, version tag, release workflow watched, exactly one `.tgz` checked, reinstalled from GitHub and verified through `/api/tools`, then the text to send), or on npm (the user runs `npm publish`, then it is checked). Every create, push, tag and publish step asks first. The plugin-development guide follows.
- [#3830](https://github.com/receptron/mulmoterminal/pull/3830) — `@mulmoclaude/core` `^7.9.0`, whose `parseInstallSource` reads `https://github.com/<owner>/<repo>` (latest release) and `…/releases/tag/<tag>` as the `github:` source, so `plugin add` and Settings take the address a browser shows; other URLs are refused with the accepted shapes. The installed-plugins guide says so.

### Office: a document conversation starts from the last one's note

- [#3792](https://github.com/receptron/mulmoterminal/pull/3792) — opening a MulmoOffice document starts a new conversation; its chat now begins with a card holding the newest note another conversation left about the document before this one started (`chatStartNotes` in `common/officeDocuments.ts`, `OfficeChatStart.vue` in `ChatView`'s new `start` slot). An empty conversation begins below the session-start window instead of under it, and a reattached session whose tmux startup mark is gone counts as started, so that window no longer stays open after a host restart.

### Less git on the server's main thread (#3801)

- [#3825](https://github.com/receptron/mulmoterminal/pull/3825) — `concurrencyLimit(n)` (`server/infra/async/concurrency-limit.ts`) caps how many git-status git processes run at once; the wait counts toward the read's duration, so queued reads on a machine that is behind are reused as slow reads.
- [#3826](https://github.com/receptron/mulmoterminal/pull/3826) — `useGitStatus(cwd, hidden)` sends nothing while the cell's header draws no git chip (a thumbnail in the roster or filmstrip, or a hidden launcher/command header); a refresh asked for meanwhile is sent once it shows again.
- [#3827](https://github.com/receptron/mulmoterminal/pull/3827) — git, `gh` and `glab` are started on a worker thread (`runToolOffLoop`, `server/git/run-tool-worker.ts`), enabled at server start, so process creation no longer blocks the thread that relays keystrokes. `gitRemote.ts` reads `origin` through `git()`, compared with the old reader over generated directories.

### Shared apps: paging in the preview (receptron/sharedapp#142)

- [#3828](https://github.com/receptron/mulmoterminal/pull/3828) — `@receptron/sharedapp` `^0.52.0`; the author's preview answers `view.page` through `POST /api/shared-app/preview/page`, giving the next slice of the order a capped index's newest window was cut from, as MulmoServer does on published pages.

## mulmoterminal@15.9.0 — 2026-12-03

> **Setup guide:** [15.9.0 — Every feature, listed in Help, and how late the server runs](https://receptron.github.io/mulmoterminal/guide/en/v15.9.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.9.0.html))

### The feature list in Settings > Help (#3809)

- [#3811](https://github.com/receptron/mulmoterminal/pull/3811) — a Feature list tab in Settings' Help group renders the bundled `docs/guide/{en,ja}/feature-list.md` in the UI language (Japanese for ja, English otherwise, with a note) through `GET /api/feature-list`, with the version it is current as of. The conversion shares the release guides' (`toGuidePage` / `frontMatterValue`). The release checklist in CLAUDE.md now checks the list as users see it there, and a spec converts the real pages.

### Release notes stop printing the guide site's markup (#3817)

- [#3818](https://github.com/receptron/mulmoterminal/pull/3818) — `server/whatsNew/siteSyntax.ts` drops kramdown attribute lines (`{: .no_toc }`, `{: .note }`, `{:toc}`, …) and the `- TOC` item, and fills `{{ site.baseurl }}` (empty: the site is served at its domain root), in the shared `toGuidePage`, so the What's new window and Settings' release notes get it as the feature list did. The broken link in 4.9.0's notes works. `test/docs/guide-pages-in-app.spec.ts` converts every release guide.
- [#3819](https://github.com/receptron/mulmoterminal/pull/3819) — a fenced code block closes only on a bare run (spaces or tabs after it), and a backtick opener whose info string holds a backtick is not a fence (CommonMark), so marker lines inside a fenced example are kept.

### Server lag in the header (#3801)

- [#3814](https://github.com/receptron/mulmoterminal/pull/3814) — `perf_hooks.monitorEventLoopDelay` sampled every 10 s keeps each period's longest stall for a minute; `GET /api/load` carries `lagMs`, and `ServerLagGauge.vue` shows `lag 1.2s` from 0.5 s (amber) and red from 2 s, on every platform. Stalls of 250 ms or more are logged. The rules are pure (`common/serverLag.ts`).
- [#3808](https://github.com/receptron/mulmoterminal/pull/3808) — a git-status read starts one `git status --porcelain=v2 --branch` instead of four or five processes (`server/git/status-v2.ts`), falling back to the long way when it fails; compared with the long way over seeded real repositories and states built on purpose.
- [#3815](https://github.com/receptron/mulmoterminal/pull/3815) — the FAQ (en, ja) explains that a MulmoTerminal started from Task Scheduler runs below normal priority, inherited by every agent, and gives the PowerShell to set the task to normal.

### Shared apps: index copies (receptron/sharedapp#78)

- [#3807](https://github.com/receptron/mulmoterminal/pull/3807) — every write path (submissions, intents, the author's preview and its undo, the roster's own edits) writes the index copy beside a write into a collection that declares `index`, in the same commit, as MulmoServer's rules require. `@receptron/sharedapp` `^0.50.0`.
- [#3810](https://github.com/receptron/mulmoterminal/pull/3810) — publish brings every declared index up to date right after the app document: missing or stale copies are written and orphans deleted (`indexBackfill.ts`).
- [#3816](https://github.com/receptron/mulmoterminal/pull/3816) — `@receptron/sharedapp` `^0.51.0`: an index whose copy schema requires a field the copy never carries is refused before anything is written.

### Dependencies

- [#3813](https://github.com/receptron/mulmoterminal/pull/3813) — resolution `**/engine.io-client/ws` `^8.23.1` for the high-severity ws advisory on the socket.io-client path the remote relay uses; dompurify, postcss and source-map-js deduplicated.

## mulmoterminal@15.8.0 — 2026-12-03

> **Setup guide:** [15.8.0 — Go back to a document's earlier version, and the apps in your theme](https://receptron.github.io/mulmoterminal/guide/en/v15.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.8.0.html))

### MulmoOffice: a document's versions, and going back to one (#3697)

- [#3800](https://github.com/receptron/mulmoterminal/pull/3800) — each row of Documents gets a Versions list (number, when, by you or the agent, newest first) with Restore on every version but the current one. Restore writes the version back to the file as a new version of the user's (`recordRestored` never folds it into the user's change before it), after recording what the file held, so nothing is lost; the agent is told with the next message. A file that cannot be kept as a version, or that changes while the restore runs, is not written over. `GET /api/office/documents/:id/versions`, `POST /api/office/documents/:id/versions/:n/restore`.

### The @mulmoclaude apps follow the theme

- [#3805](https://github.com/receptron/mulmoterminal/pull/3805) — Markdown, HTML, form, MulmoScript and collection views draw with the host's theme variables from `@mulmoclaude/markdown-plugin`, `html-plugin`, `mulmoscript-plugin` 7.1.0, `form-plugin` 2.3.0 and `collection-plugin` 7.3.0 (receptron/mulmoclaude#3751), so PluginFrame stops painting a light surface under them, in the Canvas, the Collections screen and the Collections pane. The chat picker inside the collection views takes the same theme classes; `@mulmoclaude/core` is at 7.8.1.

### Shared apps: a collection's capacity

- [#3803](https://github.com/receptron/mulmoterminal/pull/3803) — every create into a collection that declares `capacity` steps its counter in the same transaction (`countedCreate.ts`), refusing `capacity-full` past the ceiling, as the deployed rules require (receptron/sharedapp#82). Publish creates each counter only if absent; unpublish leaves them; the author's preview does not write into a counted collection.

### Docs

- [#3804](https://github.com/receptron/mulmoterminal/pull/3804) — the README calls the Canvas tools Mulmo Apps and explains MulmoKit and the two hosts; the translated READMEs follow.

## mulmoterminal@15.7.0 — 2026-12-03

> **Setup guide:** [15.7.0 — Undo in every editor, and Muse joins in](https://receptron.github.io/mulmoterminal/guide/en/v15.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.7.0.html))

### Undo and redo in every editor

- [#3781](https://github.com/receptron/mulmoterminal/pull/3781) — `plugins/editorKit/editHistory.ts` (pure: past / present / future, at most `EDIT_HISTORY_LIMIT` steps, nothing recorded for an unchanged state) and `historyKeys.ts` (Cmd/Ctrl+Z undoes, Shift with it or Ctrl+Y redoes, a press in a field is left to the field). drawVector records each save as one step, so a drag is one step and going back to the agent's version can be undone.
- [#3782](https://github.com/receptron/mulmoterminal/pull/3782) — the wiring moves into `editorKit/useEditHistory.ts`; retouchPhoto gets undo and redo, restoring its adjustments, geometry, filter and masks together.
- [#3783](https://github.com/receptron/mulmoterminal/pull/3783) — composeLayers, animateVector and editVideo, so every editor on the kit can undo and redo.

### Delete and duplicate in drawVector

- [#3784](https://github.com/receptron/mulmoterminal/pull/3784) — Duplicate (one object) and Delete (any selection) beside Move up / Move down; on the card, Delete / Backspace removes and Cmd/Ctrl+D duplicates. A locked object is not removed; a copy is placed just above the original with its names numbered apart.

### Muse: the last turn, asking, review and the conversation view (#3375)

- [#3791](https://github.com/receptron/mulmoterminal/pull/3791) — `sessionLastTurn` reads a muse session's `session.jsonl` (record shape measured on muse 1.4.25), so Bring that turn here, Exchange and Round table carry a muse cell's last exchange. The log is found through muse's index, scoped by `workspace_root`.
- [#3795](https://github.com/receptron/mulmoterminal/pull/3795) — a muse session can be asked and waited on (`waitForSessionReply`), and `review.reviewer` accepts `muse`.
- [#3797](https://github.com/receptron/mulmoterminal/pull/3797) — the phone's conversation page and the Conversation pane read a muse session (`transcript-view-muse.ts`). Every hosted agent now has a reader, and `UNREAD_SOURCES` is empty.
- [#3798](https://github.com/receptron/mulmoterminal/pull/3798) — a muse event with no `tool_calls` listed has no calls, as for the other agents.

### MulmoOffice and the chat view

- [#3794](https://github.com/receptron/mulmoterminal/pull/3794) — a document can be taken off the Documents list: a bin button on each row asks first; the file stays in the workspace and its saved versions are deleted (`DELETE /api/office/documents/:id`, #3697).
- [#3785](https://github.com/receptron/mulmoterminal/pull/3785) — the chat view fetches the turns above its newest page when you scroll near the top, as the Conversation pane does, and keeps them while it re-reads the newest page.

### Cards that follow the appearance

- [#3779](https://github.com/receptron/mulmoterminal/pull/3779) — `@gui-chat-plugin/spreadsheet` 5.3.0: the card follows the light / dark appearance (`followsAppearance`).
- [#3788](https://github.com/receptron/mulmoterminal/pull/3788) — `@gui-chat-plugin/shapescript` 8.3.0 and `@gui-chat-plugin/brep` 0.2.0, both following the appearance.

### Fixes

- [#3777](https://github.com/receptron/mulmoterminal/pull/3777) — a new width for a cell waits while its agent is in a turn and is applied when the turn ends (`server/session/pty/held-width.ts`), so an enlarge, a restore or a window resize mid-reply no longer adds a copy of Claude's screen to the tmux history. Closes #2943.
- [#3775](https://github.com/receptron/mulmoterminal/pull/3775) — a MulmoOffice delivery prepared before a document moved does not count as telling the conversation about the new file (#3697).

### Refactoring and dependencies

- [#3786](https://github.com/receptron/mulmoterminal/pull/3786), [#3789](https://github.com/receptron/mulmoterminal/pull/3789), [#3796](https://github.com/receptron/mulmoterminal/pull/3796) — the duplicate-code alerts are cleared by sharing the code: pure helpers and route prologues (#3778), the editor plugins' view props, frame scheduler and pointer drags (#3787), and the command and launcher cells' shell wiring (#3793).
- [#3790](https://github.com/receptron/mulmoterminal/pull/3790) — dependency updates.

## mulmoterminal@15.6.0 — 2026-12-02

> **Setup guide:** [15.6.0 — Every editor is a dark editor](https://receptron.github.io/mulmoterminal/guide/en/v15.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.6.0.html))

### The other four editors drawn with the editor kit (#3756 step 2, #3763)

Each card gets the kit's toolbar (the document's name; its modes and actions as icon buttons with their words in a visually hidden span and `title`; one primary action), the picture on the dark stage, the controls in the side panel (beside the picture from 760px), and `followsAppearance`. Every control, event and existing `data-testid` is kept.

- [#3765](https://github.com/receptron/mulmoterminal/pull/3765) — drawVector: select / edit points / pen and the point actions as tools, Save as PNG as the primary action; the object tree, align bar, paint controls and an Export section (Save as SVG, PNG width) in the panel.
- [#3767](https://github.com/receptron/mulmoterminal/pull/3767) — composeLayers: Save as PNG as the primary action; image failures, the layer list, the selected layer's properties and an Export section (Save as JPEG, 2x size) in the panel.
- [#3771](https://github.com/receptron/mulmoterminal/pull/3771) — animateVector: Save as animated SVG as the primary action; keyframe controls and an Export section (this frame as SVG, video) in the panel; the transport and the timeline run the card's full width under them.
- [#3772](https://github.com/receptron/mulmoterminal/pull/3772) — editVideo: the file name (full path as the tooltip), split / move earlier / move later / delete and Send as tools, no primary action (it saves no file); the transport and timeline directly under the video, the clip list and text editor in the panel. Its stage is not sticky, so it cannot scroll over the transport.

### Fixes

- [#3766](https://github.com/receptron/mulmoterminal/pull/3766) — Undo of a deleted memory checks the trashed file's text as well as its device and inode, so on Linux a new file that was given the same inode is no longer put back under the memory's name (closes #3764).

### Tests, CI and dependencies

- [#3769](https://github.com/receptron/mulmoterminal/pull/3769) — a generated test pins that placing, closing and re-reading the grid never leaves a cell at or past `nextUid`.
- [#3770](https://github.com/receptron/mulmoterminal/pull/3770) — macOS tests run only on the daily schedule and on dispatch; pull requests and pushes test on ubuntu (and Windows on PRs) (#3768).
- [#3761](https://github.com/receptron/mulmoterminal/pull/3761), [#3774](https://github.com/receptron/mulmoterminal/pull/3774) — dependency updates.

## mulmoterminal@15.5.0 — 2026-12-02

> **Setup guide:** [15.5.0 — A dark editor for retouching photos](https://receptron.github.io/mulmoterminal/guide/en/v15.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.5.0.html))

### A shared dark editor kit, and retouchPhoto drawn with it (#3756)

- [#3757](https://github.com/receptron/mulmoterminal/pull/3757) — step 1 of 2. `plugins/editorKit/kit.css` is the editors' shared look (a toolbar of icon buttons with one primary action, a stage for the picture, a side panel with tabs, foldable sections and slider rows), coloured from the app's theme variables inherited into the plugin's shadow root, with the default theme as fallback; a container query puts the panel beside the picture from 760px. `rangeFill.ts` (pure) colours a slider's track from its resting value to its current one; `tabKeys.ts` gives the tabs Left / Right / Home / End. retouchPhoto uses it: the file name in the toolbar (full path as the tooltip), Auto / Show masks / Before / Back to the agent's values / Send as icon buttons (their words kept in a visually hidden span and `title`), Save as the primary action, the photo on a dark stage, and the controls in four tabs (Adjust, Filters, Crop & rotate, Masks), all kept mounted. `followsAppearance` is set. Every control, value, event and `data-testid` is unchanged. The other editors follow in step 2.

### A cell's terminal is filed under the cell's own id (#3672)

- [#3753](https://github.com/receptron/mulmoterminal/pull/3753) — stage 1: `Cell.id` (a UUID made once by `insertCellAfter` or the entry cell, kept by `parseGridState`, made by `migrateLegacy`, dropped from the server copy's offered layout so a placed cell gets a new one); `NewCell` is a cell before the grid places it; `src/components/cellIds.ts` (pure) keeps a stored id that is a UUID no earlier cell holds.
- [#3755](https://github.com/receptron/mulmoterminal/pull/3755) — stage 2: a connection is filed under `cell-<id>` instead of `cell-<uid>`, the position `parseGridState` renumbers on every read. `src/components/cellSlotKey.ts` (pure) maps between a cell's number and its key over the grid's cells; `TerminalCell` / `LauncherCell` take a `cellId`; every other `cell-<uid>` builder (grid, close, placement, mark-unread, office, palette, jumps, header cell actions) asks the grid. Labels that show a cell's number read it through a registered lookup (`cellSlotNumbers.ts`).
- [#3759](https://github.com/receptron/mulmoterminal/pull/3759) — stage 3: `freeCellNumbers` and the `taken` argument of the office placements are removed; after stage 2 they were only ever asked about `nextUid`, which no cell holds. `test/src/components/gridNextUid.spec.ts` pins, over generated operations, that every cell's number is below `nextUid`. The slot terminate on close and the session-mismatch reconnect in `attach` are kept (each still has a job) with their comments corrected.
- [#3754](https://github.com/receptron/mulmoterminal/pull/3754) — `TerminalGridApps.spec.ts`'s fixture gets the id `Cell` now requires (it merged alongside #3753).

### CI

- [#3760](https://github.com/receptron/mulmoterminal/pull/3760) — pull-request CI no longer waits on the org's macOS runner cap for what it does not need: a push to `main` runs the tests on ubuntu only, `package-smoke` runs on ubuntu and Windows (macOS daily and on dispatch), and the concurrency group includes the event so a pending push cannot displace the daily run. Pull requests still test on ubuntu and macOS. Closes #3758.

## mulmoterminal@15.4.0 — 2026-12-02

> **Setup guide:** [15.4.0 — Open any app by name, from any cell](https://receptron.github.io/mulmoterminal/guide/en/v15.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.4.0.html))

### Open any app by name, from any cell (#3741)

A cell is handed only the tool groups its folder switched on. An app (a GUI tool, installed plugins included) the user names can now be opened for any cell anyway, through one route that runs the same broker an agent's MCP call does, so the session's restriction (#3033) still holds and the card reaches the Canvas the same way.

- [#3742](https://github.com/receptron/mulmoterminal/pull/3742) — part 1: `POST /api/apps/call { sessionId, toolName, arguments }` connects an in-memory MCP client to the session's GUI MCP server (all groups, the session's `restrictedTo`) and calls the tool; it learns nothing about the session's groups. Refused before dispatch: a name no tool has (404), a tool in no group (it starts or drives other sessions) and the tools in `NEVER_AUTO_APPROVED_TOOLS`, which keep their permission prompt (403). New CLI `mulmoterminal app list` / `mulmoterminal app <tool> ['<json>' | -] [--session <id>] [--port <n>]`: the session from `MULMOTERMINAL_SESSION_ID`, the port from `--port`, `MULMOTERMINAL_PORT`, `PORT` (1..65535, refused otherwise); exit 2 on bad arguments, 1 on a refusal or a server failure; a 120 s time-out says the app may still finish. Verified live: an explicit call for a grid cell with no Canvas open enlarges it and opens its Canvas.
- [#3749](https://github.com/receptron/mulmoterminal/pull/3749) — part 2: the bundled skill `mulmoterminal-app` tells an agent to call an app only when the user names it (a generic request is suggested and confirmed), to prefer the tool when it already has it, and to go `list` → `describe` → one call with the JSON on standard input, stopping on a refusal. New `mulmoterminal app describe <tool>` and `GET /api/apps/:toolName` (`{ name, description, group, parameters }`, refused as a call would be); `mulmoterminal app call <tool>` for an app named `list`, `describe` or `call`. The skill's fallback is `npx -y "mulmoterminal@>=15.4.0" app`, pinned by a spec. `startAgentPty` now gives every agent cell `MULMOTERMINAL_SESSION_ID` under the spawner's own environment, so Copilot and Muse cells can run the command; Muse's plugin bridge still resolves its session through `/api/mcp-resolve`.
- [#3750](https://github.com/receptron/mulmoterminal/pull/3750) — part 3: an **Apps** button in the Canvas header (`AppLauncher.vue`). `GET /api/apps?sessionId=` lists the grouped apps a call accepts, cut to the session's restriction (not `/api/tools?sessionId=`, which narrows to the folder's learned groups). Choosing one builds a form from its JSON Schema (`src/utils/appForm.ts`): text, number, integer, boolean and enum controls, JSON for the rest, a **Choose…** file dialog for a string named `...path`; a required object with nothing required inside it is sent as `{}` when left empty. A refusal is shown in the form. Late answers are dropped by a generation token. The refusal rule moved to `common/appCallRefusal.ts` so the page and the server share it. Not on a remote cell. Text in five locales.
- [#3752](https://github.com/receptron/mulmoterminal/pull/3752) — part 4: the `apps-open` keymap and cell action, listed by the command palette as **Apps on the Canvas**: the grid opens the cell's Canvas and then raises a one-shot request the Canvas takes (`canvasAppsRequest.ts`), only when that request put the Canvas on that cell. Found by driving the page: the button was hidden in a cell whose agent has no drawing tools, and such a Canvas then hid the card; it is now offered there, and the Canvas emits `appOpened` so the grid re-asks the store (`adoptStoredCard`).

### Canvas

- [#3739](https://github.com/receptron/mulmoterminal/pull/3739) — a card taller than the pane opens at its top (less the pane's padding, clamped to the end) instead of its last lines; a shorter one still ends the pane. The follow gate (`src/utils/canvasFollow.ts`) is now `landed` / `reading` / `away`: a new card is followed unless `away`, a resize re-pins only `landed`. Closes #3718.
- [#3744](https://github.com/receptron/mulmoterminal/pull/3744) — the generate-image card's Tailwind layer imports `tailwindcss` with `source(none)`, so it scans only the plugin dists it names instead of the whole app; a spec requires it of every stylesheet that names an `@source`. Closes #3641.

### Terminal

- [#3751](https://github.com/receptron/mulmoterminal/pull/3751) — a new terminal width reaches the pty only once it stops changing (a trailing 150 ms settle, `ptyWidthSettle.ts`), so dragging the window no longer adds a copy of a Claude cell's screen to the tmux history per intermediate width (anthropics/claude-code#46834). A height-only change and a same-size re-send still go at once; a height change during a pending width goes at the width the pty has.

### MulmoOffice (#3697)

- [#3745](https://github.com/receptron/mulmoterminal/pull/3745) — a document's version copies (`versions/<n><ext>`) are found and pruned by number, not rebuilt from the current extension, so a revision presented under another extension no longer hides and then prunes the earlier copies (`server/office/versionCopies.ts`).
- [#3746](https://github.com/receptron/mulmoterminal/pull/3746) — opening a document rechecks the workspace after every await before the open request, including `newConversation`, and answers `failed` when it moved.
- [#3747](https://github.com/receptron/mulmoterminal/pull/3747) — the office intro and the documents' context carry a per-session generation, so an answer that goes out after `/clear` or `/resume` does not mark the new conversation as told.
- [#3748](https://github.com/receptron/mulmoterminal/pull/3748) — a change found when a turn ends is credited by `turnEndAuthor` to the one other conversation still in a turn on that document (or to no session when several are), not to the conversation that stopped.

### Wiki, Library and transcripts

- [#3740](https://github.com/receptron/mulmoterminal/pull/3740) — wiki tables share the Markdown prose table rules (borders, padding, header row), the wiki overlay uses the sans font, and wiki table cells get a `min-width: 6em` floor so Japanese first-column labels do not wrap. Closes #3665.
- [#3743](https://github.com/receptron/mulmoterminal/pull/3743) — the JSONL range reader keeps an unfinished line as pieces and joins it once, instead of `Buffer.concat` per chunk (quadratic in the line's length); the splitter is the pure `server/infra/fs/line-splitter.ts`. Closes #3339.

### Maintenance

- [#3738](https://github.com/receptron/mulmoterminal/pull/3738) — dependency update.
- [#3737](https://github.com/receptron/mulmoterminal/pull/3737) — the features guide's office row describes MulmoOffice as shipped in 15.3.0.

## mulmoterminal@15.3.0 — 2026-12-02

> **Setup guide:** [15.3.0 — Draw, animate and edit video on the Canvas, MulmoOffice, plugins without a restart](https://receptron.github.io/mulmoterminal/guide/en/v15.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.3.0.html))

### `drawVector`: a vector drawing on the Canvas (#3676)

A new GUI tool, shipped as an in-tree local plugin (`plugins/drawVector/`), for drawings made of named vector objects (an icon, a logo, a simple illustration, a diagram). It is in the `render` group and in `AUTO_ALLOWED_TOOLS` (it reads no file and writes only the user's download), one card per `title`, with card text in five locales.

- [#3701](https://github.com/receptron/mulmoterminal/pull/3701) — part 1: the document (a view box, a background, objects bottom first; paths with curve handles, open or closed, rectangles with a corner radius, ellipses, lines, polygons and stars, text, and groups nested up to 8 deep; each with fill, outline (width, colour, dashes, caps, joins), opacity, visibility, lock, and a place / turn / scale about its point; names unique across the whole tree, so the agent addresses any object by name). One rendering (`svg.ts`): the card shows the SVG string as an `<img>` (nothing in a drawing can run in the page; text is escaped), **Save as SVG** saves the same bytes, **Save as PNG** draws it at a width the user picks within the canvas limits. On the card: press to select and move, a corner scales about the object's point (Shift keeps proportions), the round handle turns it (Shift snaps to 15 degrees), arrow keys on a focused handle; edits in `viewState`, **Send this to the agent** / **Back to the agent's version** as in `composeLayers`. Text bounds are estimated (they only size the selection box).
- [#3704](https://github.com/receptron/mulmoterminal/pull/3704) — fixes from the review of part 1: the rotate handle now turns by the pointer's swing round the object's point since the press (a press alone turned text starting at its point by about 48 degrees); a group's hidden children no longer count in its box, so an all-hidden group cannot be picked; path points dropped past `MAX_POINTS` or unreadable are named in the result; the schema lists every field an object takes.
- [#3707](https://github.com/receptron/mulmoterminal/pull/3707) — part 2: **Select** / **Edit points** / **Pen** modes. Edit points shows a path's anchors and curve handles: drag an anchor (its handles follow) or a handle (the opposite stays in line at its own length; Alt moves it alone), arrow keys nudge (Shift for 10), Delete or Backspace or **Delete point** removes one, **Close path** / **Open path** (a closed shape left with fewer than three points opens). The **Pen** starts a new path (named `path`, numbered if taken) or adds to the selected open path's end: a press adds a point, a drag pulls out its curve, a press on the first point closes it; Enter, Escape or **Done** ends it. The pointer is taken back through the path's transform, so a moved, turned or scaled path is edited where it is shown.
- [#3711](https://github.com/receptron/mulmoterminal/pull/3711) — part 3: **Objects** lists the drawing top first with groups opened out — pick any object, including one inside a group (Shift adds to the selection), show or hide, lock, **Move up** / **Move down** in its own stack. **Fill and outline** edits the selected object's name, opacity, fill or none, outline colour or none, width, dashes, line ends and corners (a group gets only name and opacity; a line or open path is not offered a fill). **Align**: with two or more top-level objects selected (Shift-press on the drawing or Shift-pick in the list) align left / centre / right / top / middle / bottom to the box around them all; with three or more, space centres evenly across or up and down. A name already taken numbers only the renamed object. Closes #3676.

### `animateVector`: keyframe animation of a vector drawing (#3715)

- [#3717](https://github.com/receptron/mulmoterminal/pull/3717) — part 1: a new local-plugin GUI tool. The document is `drawVector`'s drawing, flat, plus a length in seconds, a loop flag and, per object name, a track of keyframes setting any of x, y, rotation, scaleX, scaleY and opacity, each with an easing to the next (linear, ease in, ease out, ease in-out, hold). A property moves only between the keyframes that set it and holds before the first and after the last; one no keyframe sets keeps the object's own value; rotation is not wrapped. The card plays the frame at the play head, with pause / play, a time slider, **Loop**, **Save as animated SVG** (SMIL, sampled from the same interpolation, a hold drawn as a step; a viewer without SMIL shows the first frame) and **Save this frame as SVG**. `drawVector`'s `svg.ts` gains shared pieces with unchanged output. The tool definition refers to `drawVector` for the objects instead of repeating their schema.
- [#3722](https://github.com/receptron/mulmoterminal/pull/3722) — part 2: a **Timeline** with a row per object and its keyframes as marks: press or drag along the ruler to scrub; drag a keyframe, or arrow keys on it (0.1 s, Shift 1 s), to retime it (snapped to a hundredth of a second; landing on another keyframe's time replaces it). **Add keyframe** at the play head holds the values at that moment, so the motion does not change until it is moved (an untracked object starts a track with its own placement); the picked keyframe's time (applied when the field is left), its easing, and **Delete keyframe**. Edits in `viewState`; **Send this to the agent** / **Back to the agent's version**.
- [#3726](https://github.com/receptron/mulmoterminal/pull/3726) — part 3: **Save as video (WebM)**. Every frame is drawn from the same interpolation (nothing is captured from the playing card) and recorded with `MediaRecorder` in real time, 30 fps, at most 1920 px on the longer side with both sides even, transparent areas white; `vp9`, then `vp8`, then plain `video/webm`. The button shows the share done; a browser that cannot record WebM, or a failed recording, gets a message; leaving the card aborts the recording. Closes #3715.

### `editVideo`: a video edit shown before it is rendered (#3716)

- [#3724](https://github.com/receptron/mulmoterminal/pull/3724) — part 1: a new local-plugin GUI tool, one card per `videoPath` (an absolute MP4 / WebM / MOV path), in `render` and auto-allowed. The document is the source path, clips (`start`, `end`, `speed`, in source seconds and play order) and timed texts (`text`, `start`, `end`, `position` top / middle / bottom, on the edited timeline); out-of-range values are clamped and an unusable clip or text is dropped and named. The card plays the edit from the original file through the one-file grant: it seeks to each clip's start, sets its speed, and draws the text over the video at its times; play / pause, a slider over the edited timeline, and lists of clips and texts (a row plays from there). The card writes nothing. The `mulmoterminal-video-edit` skill gains "Show the plan before you render" (render only once the user agrees, and how to render a plan with ffmpeg and an ASS file).
- [#3727](https://github.com/receptron/mulmoterminal/pull/3727) — part 2: a timeline with a bar per clip: drag a bar's ends (or arrow keys, 0.1 s / Shift 1 s) to trim, **Split at the play head**, **Move earlier** / **Move later** (arrow keys on a bar too), **Delete clip** (never the last). The player shows the frame at the edge being dragged; any clip edit pauses it. Edits in `viewState`; **Send this edit to the agent** hands back the whole edit as JSON ending "Render exactly this."; **Back to the agent's version**. Also fixed: a text cut to 500 characters on a space no longer makes the card draw nothing.
- [#3730](https://github.com/receptron/mulmoterminal/pull/3730) — part 3: the text list becomes an editor: words, start and end (applied when the field is left), position, move to start at the play head keeping its length, play from it, delete; **Add text at** the play head (three seconds long, or to the edit's end). A text change does not pause the player. A text left past the edit's end by a clip trim or delete is kept and marked as not seen rather than dropped. The skill and tool prompt say text can be edited on the card and is in the hand-back. Closes #3716.

### `composeLayers`: blend modes and per-layer tone (#3675, part 3)

- [#3696](https://github.com/receptron/mulmoterminal/pull/3696) — every layer takes a `blend`, one of the 2D canvas's sixteen modes (multiply, screen, overlay, soft light, …), set per layer as `globalCompositeOperation` so the preview and the export blend alike; **Properties** gets a **Blend** menu. A photo layer takes `adjustments`, the light and colour keys `retouchPhoto`'s masks take (read by the same function), with **Adjustments** sliders in `retouchPhoto`'s words and a **Reset**; the card tones a reduced copy, the export the full photo, and toned copies are cached. Both fields are written only when used, so earlier documents still pass. Also fixed: a photo layer not at the origin was drawn out of place (its x and y were added twice). Closes #3675.

### Canvas cards: fixes

- [#3713](https://github.com/receptron/mulmoterminal/pull/3713) — the `retouchPhoto` card no longer scrolls the photo out of view: the preview sticks to the top of the pane (45vh, was 60vh) while the controls scroll under it, and Light, Colour, Detail, Effects and Orientation fold under their headings (Light and Colour start open). `PluginFrame` clips with `overflow: clip` instead of `hidden`, which had made the card's mount a scroll container that a sticky element stuck to. Closes #3712.
- [#3728](https://github.com/receptron/mulmoterminal/pull/3728) — a drag whose pointer capture is lost without a `pointerup` or `pointercancel` now ends and keeps what was dragged, on every graphics card (`animateVector`'s timeline, `composeLayers`' handles, `drawVector`'s handles, point editor and pen, `retouchPhoto`'s mask handles, crop and brush). Before, the gesture stayed held and every later press was refused.

### Your own grid orders (#3668)

- [#3708](https://github.com/receptron/mulmoterminal/pull/3708) — step 1: the three built-in orders (`manual`, `auto`, `priority`) are key lists (`common/gridOrder.ts`) run through one comparator (`src/components/gridOrderCompare.ts`). No visible change; checked against the old `orderCells` over generated grids. Plan: `plans/feat-3668-custom-grid-order.md`.
- [#3709](https://github.com/receptron/mulmoterminal/pull/3709) — step 2: the server's existing activity stamp goes out as `changedAt` on the `sessions` row and the `/api/activity` snapshot (and through a remote host), and the grid keeps per session `since`, when it entered its current attention state. A stamp-less push falls back to the browser's clock; a missing one is unknown.
- [#3710](https://github.com/receptron/mulmoterminal/pull/3710) — step 3: `gridOrders` in the global config, named orders each a list of keys — `status` (ranks; an inner list is one rank), `statusChangedAt` (newest or oldest first; working cells are never moved by it, and an unknown time counts as oldest) and `priority` — with ties falling to the hand-arranged order and launch cells last. Each is listed in the toolbar's order menu and the command palette under the three built-ins; the grid stores `custom:<id>`, and an order removed from the config falls back to manual without forgetting the choice (the menu says it is no longer in `gridOrders`). A malformed entry is dropped on its own. Written by the `mulmoterminal-dirs` skill; no Settings control. The ordering guide (en/ja) gains "Your own orders". Closes #3668.

### Office: a place in the toolbar, and documents (MulmoOffice)

- [#3699](https://github.com/receptron/mulmoterminal/pull/3699) — Office is the third place in the toolbar, beside the terminals and Collections, and is switched to in place. The toolbar no longer disappears in the office: its first three buttons are the same everywhere, the middle belongs to the place on screen (in the office: **New chat**, **Documents**, **Chats**), and the right end (help, settings) is shared. `/office` is a route of its own rather than a mode kept per tab, so the office bar's **Settings** and **MulmoTerminal** buttons are gone. The grid and the office show one set of cells (`grid_v2`), each with its own view: what the grid had enlarged and its page are kept while the office is on screen and given back when it is left, and the office returns to the conversation it showed last (remembered by session, in this browser). Conversations an earlier version kept in the office's own grid (`grid_office_v1`) are taken into the one grid on first load. A full-screen view opened over the office keeps the office under it. Only a conversation the office has had on screen is reported to the server as an office session. The command palette's screens gain **Office**. Plan: `plans/feat-office-toolbar-switch.md`.
- [#3720](https://github.com/receptron/mulmoterminal/pull/3720) — the first of the three places is named **Terminals** instead of **Grid view** (label and tooltip in all five languages, and the command palette's row; the keymap action `screen-terminals` keeps its name). While the office is the place, the name at the top left and the browser tab's title read **MulmoOffice**; a full-screen view keeps the name of the place it was opened over.
- [#3719](https://github.com/receptron/mulmoterminal/pull/3719) — fixes to the above: a terminal picked from the command palette, a session's link or a newly opened terminal while the office is on screen is now what the grid shows (leaving the office used to put back the grid's earlier view, and the pick was not stored), and a chat started while the documents list is open is no longer hidden behind it.
- [#3687](https://github.com/receptron/mulmoterminal/pull/3687) — documents in the office. What the agent makes in an office conversation (a document, a spreadsheet, a deck) is kept as one document and listed under **Documents**; opening one starts a new conversation about it, with a note of the recent conversations handed to the agent. Versions are recorded as the agent or the user changes the file, and a change the user makes in the pane is told to the agent with their next message. The agent is told all of this through a second `UserPromptSubmit` hook (`/api/hook/context`), so nothing appears in the chat. Files are made under `<workspace>/artifacts/documents`; the record and version copies live in `~/.mulmoterminal/office-documents/`. Going back to an earlier version is not offered yet. Edge cases left open are in [#3697](https://github.com/receptron/mulmoterminal/issues/3697).

### Installed plugins: private repositories, local files, no restart, and a skill that builds one (#3705, #3721, #3714)

- [#3706](https://github.com/receptron/mulmoterminal/pull/3706) — `plugin add github:<owner>/<repo>#<tag>` and Settings → Installed plugins install from a **private** repository's release when `GITHUB_TOKEN` is set, passed to core's `installRuntimePlugin` as `githubToken` (the CLI reads it from its shell; the server once, at start). A `github:` install that fails with HTTP 404 and no token sent gets one more line saying a private repository needs `GITHUB_TOKEN`. The token is never printed or written to the ledger. The rule is pure and shared (`bin/github-token.js`). Closes #3705.
- [#3723](https://github.com/receptron/mulmoterminal/pull/3723) — `mulmoterminal plugin add ./my-plugin-0.1.0.tgz`: `file:<path>` or anything path-like is resolved from the current folder and passed to core as `file:<absolute path>` (`@mulmoclaude/core` `^7.6.0`); a bare `<name>.tgz` is a file only when it exists there, else an npm name; `github:` and npm names pass as typed; a folder is refused ("run `npm pack` in it"). Settings refuses `file:` (400), so a page cannot make the server read local paths. New developer page `docs/guide/{en,ja}/plugin-development.md`: sources and checks, the ledger, loading, a tool call, the View, the factory runtime, the development loop and troubleshooting. Closes #3721.
- [#3725](https://github.com/receptron/mulmoterminal/pull/3725) — the guide's template step is `npx create-mulmoclaude-plugin @you/my-plugin` (the template is on npm) instead of a build from a MulmoClaude checkout.
- [#3731](https://github.com/receptron/mulmoterminal/pull/3731) — a running server reads the ledger again a moment after `plugins/` changes (an install or removal from the CLI or Settings, a hand edit, MulmoClaude writing the same workspace): `fs.watch` on `plugins/` (created if missing), reacting only to `plugins.json` and `*.tgz`, one reload at a time. The live lists are replaced in place, so every reader sees the current offer; an existing but unreadable ledger keeps the current offer; an already-loaded plugin is reused. `installed-plugins:changed` refreshes Settings' list. `@mulmoclaude/core` `^7.7.0` (a same-version reinstall with new bytes unpacks to a new folder). "Restart MulmoTerminal" is gone from the CLI, Settings and the guides.
- [#3732](https://github.com/receptron/mulmoterminal/pull/3732) — an agent already running is told: the GUI MCP endpoints (`/api/mcp/:sessionId`, `/api/mcp/:group/:sessionId`) answer `GET` with an event stream (406 without `Accept: text/event-stream`; at most 8 per session and 256 per server, then 429), the broker declares `tools.listChanged`, and each ledger reload writes `notifications/tools/list_changed` to every open stream. Claude Code holds the stream and lists its tools again; codex never opens it; other agents were not measured. POST stays stateless.
- [#3735](https://github.com/receptron/mulmoterminal/pull/3735) — an open page follows: on `installed-plugins:changed` and on reconnect it lists again and loads Views that are new, reinstalled or re-versioned, and drops removed ones (`planViewSync`). Each `/api/plugins/runtime/list` entry gains `contentKey` (the package's sha256), and asset URLs take an optional `@<contentKey>` segment, so a same-version reinstall is a new URL — both additions MulmoClaude's route ignores. A plugin with no `dist/vue.js` has its previous View removed; a changed `css` replaces the stylesheet in a card already drawn.
- [#3736](https://github.com/receptron/mulmoterminal/pull/3736) — bundled skill `mulmoterminal-plugin-create`: asks what the tool should do one question at a time, checks the tool name is free, shows the spec for approval, scaffolds with `npx create-mulmoclaude-plugin@latest`, builds, packs and installs into this workspace with `plugin add ./x.tgz --cwd <workspace>`, and tries it, after every change; publishing only on request, with `npm publish` left to the user. Settings → Installed plugins gains a **Make a plugin** button. Closes #3714.

### CI, tests and docs

- [#3700](https://github.com/receptron/mulmoterminal/pull/3700) — `package-smoke`'s build step gets `NODE_OPTIONS=--max-old-space-size=6144`: on macOS `vue-tsc` ran out of heap while `npm pack` ran the full build.
- [#3734](https://github.com/receptron/mulmoterminal/pull/3734) — two CI timeouts not about the code under test: twelve config specs loaded the `config-routes` graph cold in their first test (now warmed once at module scope, `test/helpers/warmImport.ts`), and hooks that spawn git ran on the default hook timeout (now the budget their tests have). Closes #3733.
- [#3703](https://github.com/receptron/mulmoterminal/pull/3703) — README and the feature reference (en/ja) describe office mode, the chat view's **Answer here** / **Session start** window, and the **Earlier messages in the conversation view** button. Closes #3702.
- [#3698](https://github.com/receptron/mulmoterminal/pull/3698) — a plan only: `plans/feat-office-notebooks.md`, Notebooks in the office for sources the user brings in, beside Documents. Nothing is built.

### Dependencies

- [#3729](https://github.com/receptron/mulmoterminal/pull/3729) — routine update: `marked` `^18.4.0` (deduped to one copy so its types match across packages), `vue-router` `^5.6.0`, `eslint-plugin-vue` `^10.13.0`, `vue-eslint-parser` `^10.5.0`, and the lockfile.

## mulmoterminal@15.2.0 — 2026-12-01

> **Setup guide:** [15.2.0 — Retouch photos and lay out images on the Canvas, office mode, installed plugins](https://receptron.github.io/mulmoterminal/guide/en/v15.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.2.0.html))

### `retouchPhoto`: parametric photo retouching on the Canvas (#3637, #3639, #3640, #3674)

A new GUI tool, shipped as an in-tree local plugin (`plugins/retouchPhoto/`, `plugins.json` `local`). The agent reads the photo itself, chooses absolute values (every call carries the whole set; an omitted value is neutral), and the card draws the photo with them applied on a downscaled preview. The user fine-tunes, compares, hands the values back, and saves the full-resolution result as a JPEG download; the original file is never modified and the server writes nothing. The photo is read through the existing one-file grant (`POST /api/files/grant`), so `imagePath` must be absolute (or `~/`); the card is not drawn for a remote-host session. Card text lives in the plugin (`plugins/retouchPhoto/i18n/`, five locales).

- [#3638](https://github.com/receptron/mulmoterminal/pull/3638) — the minimal tool: exposure, contrast, highlights, shadows, temperature, tint and saturation as sliders; **Show the original** (a toggle, `aria-pressed`), **Back to the agent's values**, **Send these values to the agent** (typed into the terminal through `sendTextMessage`) and **Save as JPEG**. Slider changes persist in `viewState` and win over the agent's values on a redraw; one card per image path as spelled. Closes #3637.
- [#3644](https://github.com/receptron/mulmoterminal/pull/3644) — **Straighten**: `geometry.straighten` (-45..45 degrees, positive clockwise; the prompt says which sign a down-to-the-right horizon needs). The frame is turned about its centre and enlarged by the smallest scale that leaves no blank corner, so the output keeps the original's size and aspect ratio. A 3x3 level grid shows while the slider has focus.
- [#3647](https://github.com/receptron/mulmoterminal/pull/3647) — **Rotate left** / **Rotate right** (`geometry.rotate`, 0/90/180/270 clockwise) and **Flip horizontal** / **Flip vertical** toggles, grouped under **Orientation**. Order is rotate, then straighten, then flip, each on the photo as it then looks; the controls act in the on-screen direction under a flip.
- [#3652](https://github.com/receptron/mulmoterminal/pull/3652) — **Crop**: `geometry.crop` as fractions of the frame after the other geometry, applied last. The card shows the whole frame with a box (drag the middle or arrow keys to move, a corner or Shift+arrow to resize), a ratio menu (free, original, square, 4:5, 3:2, 16:9, 9:16) and **Reset crop**. Rotating or flipping carries the crop with the frame (a locked 16:9 becomes 9:16); one drag per pointer, and a cancelled gesture restores the box.
- [#3656](https://github.com/receptron/mulmoterminal/pull/3656) — brightness, brilliance, black point and white point, and the sliders grouped under **Light**, **Colour** and **Orientation**. The tone curve is a chain of steps each non-decreasing on its own, so no combination swaps two tones (a generated test holds it). A stored card may lack an adjustment (read as neutral).
- [#3658](https://github.com/receptron/mulmoterminal/pull/3658) — a **Filters** row with nine looks of our own (crisp, warm, cool, soft, faded, sunset, film, black and white, stark), each thumbnail showing this photo in that look, and an **Intensity** slider; the agent sets `filter: { name, intensity }`. A filter is a layer over the sliders rather than values written into them, so the sliders still work on top; a newly chosen look starts at full strength.
- [#3660](https://github.com/receptron/mulmoterminal/pull/3660) — an **Effects** group: vignette (with midpoint and roundness), fade and grain. Vignette and grain run on the finished frame (after the crop), grain is repeatable and scales with the photo so preview and save match.
- [#3662](https://github.com/receptron/mulmoterminal/pull/3662) — a **Detail** group: sharpness, definition and noise reduction (edge-aware), on a three-pass box blur whose cost follows the pixel count, not the radius. Detail runs before vignette and grain; radii scale with the long edge.
- [#3664](https://github.com/receptron/mulmoterminal/pull/3664) — `retouchPhoto` moves from the `media` tool group to `render` (the Canvas switch) and joins `AUTO_ALLOWED_TOOLS`: it returns only the path and the values, accepts only image types, starts no process and writes nothing. A folder with only `media` on no longer has it. Closes #3663.
- [#3667](https://github.com/receptron/mulmoterminal/pull/3667) — each slider's schema description no longer repeats its range and "0 is unchanged": the range lives in `minimum` / `maximum` and the neutral rule is said once, shortening the definition sent on every turn. Closes #3666.
- [#3669](https://github.com/receptron/mulmoterminal/pull/3669) — **Tilt-shift**: a sharp band with strength, position, width and angle sliders; dashed lines mark the band's edges while one of them has focus. One blur per channel mixed in by distance from the band; order on the frame is detail, tilt-shift, then vignette and grain.
- [#3670](https://github.com/receptron/mulmoterminal/pull/3670) — **Vertical perspective** / **Horizontal perspective** (`geometry.perspectiveVertical` / `perspectiveHorizontal`): a homography pass with bilinear sampling, so straight lines stay straight and no blank area appears. Order is rotate, perspective, straighten, flips, crop. Closes #3639.
- [#3671](https://github.com/receptron/mulmoterminal/pull/3671) — vibrance (muted colours gain more than vivid ones, skin-like colours are spared) and split toning (a shadow tint, a highlight tint and a balance), in the Colour group. Split toning never changes brightness; a hue does nothing at amount 0.
- [#3673](https://github.com/receptron/mulmoterminal/pull/3673) — **Auto**: the card measures the untouched photo (mean and percentile brightness, crushed and blown shares, warm/cool and green/magenta cast, mean saturation) and sends that with a request to choose every value from neutral and explain each in the note; the agent answers with an ordinary call. No new tool argument. Closes #3640.
- [#3680](https://github.com/receptron/mulmoterminal/pull/3680) — local adjustments: `masks`, each a name, a shape (`linear` gradient or `radial` ellipse with feather and invert, in fractions of the finished frame) and its own light and colour adjustments, applied over the global result before detail and effects. **Show masks** tints where they reach.
- [#3681](https://github.com/receptron/mulmoterminal/pull/3681) — masks are editable on the card: a **Masks** section with **Add gradient** / **Add ellipse** and a list; the selected mask gets handles on the photo (a gradient's two ends; an ellipse's centre, a width handle that also turns it, and a height handle; arrow keys move a focused handle) and its own sliders, feather, name, **Invert** and **Delete mask**. Masks persist in `viewState`, and **Show masks** shows only the selected one. Also fixed: Save while the crop was being edited used the preview's whole-frame mask copy; a cancelled drag (crop box included) now restores the shape it started from.
- [#3685](https://github.com/receptron/mulmoterminal/pull/3685) — a brush mask: **Add brush**, then paint on the photo with **Brush size** and **Softness**, and **Erase** with the same brush. Stored as a coarse alpha grid in canonical run-length text, decoded strictly; the agent reads it in the hand-back and passes it back unchanged. Painting keeps the stronger value, so going over a stroke does not harden its edge. Closes #3674.

### `composeLayers`: an image laid out from layers (#3675, parts 1 and 2)

- [#3690](https://github.com/receptron/mulmoterminal/pull/3690) — a new local-plugin GUI tool. The document is data: canvas size and background, and layers bottom first, of four kinds — image (through the one-file grant, cover / contain / stretch, optional crop), text (generic font families only, size, weight, colour, alignment, wrapping at the box width), shape (rounded rectangle, ellipse or line, fill and outline) and fill (colour, or linear or radial gradient) — each with a box, rotation, opacity and visibility. One renderer draws the preview and the export: **Save as PNG** / **Save as JPEG** (a transparent document is put on white for JPEG), with **2x size** offered while the doubled area stays within WebKit's canvas limit. Reading is lenient: out-of-range values are clamped, an unknown layer or a bad image path is dropped and named in the result message, and the call never fails. The card is identified by `title`. It is in the `render` group and auto-allowed, like `retouchPhoto`, whose photo-path check and download helper it now shares (the refused-type message to the agent says "draw" instead of "retouch").
- [#3692](https://github.com/receptron/mulmoterminal/pull/3692) — arranging on the card: press a layer on the picture to select and drag it; a corner resizes it in its own turned frame (Shift keeps proportions), the round handle above turns it (Shift snaps to 15 degrees), and arrow keys do the same on a focused handle. A **Layers** panel (top first) reorders by drag or **Bring forward** / **Send backward**, shows/hides, locks, **Duplicate**s and **Delete layer**s; **Properties** edits the selected layer's name, box, rotation, opacity and kind-specific fields (an image's path is shown but not editable). Every edit goes back through `readComposition`; edits persist in `viewState`; **Send this to the agent** hands back the whole document as JSON and **Back to the agent's version** undoes the user's edits. `locked` joins the tool definition, written only when true so part-1 documents still pass the stored-card guard.

### Office mode (MulmoOffice, first step)

- [#3655](https://github.com/receptron/mulmoterminal/pull/3655) — `mulmoterminal --office`, or the `/office` address, shows the grid as one chat with the agent: the workspace's Claude cell is enlarged and drawn as a chat, and the toolbar, roster and cell header are left out. It is the same grid, cells and sessions, remembered per tab. An office bar carries **New chat**, **Chats** (the workspace's conversations to go back to), **Settings**, and **MulmoTerminal** to return to the full app. When Claude stops on a screen the chat cannot answer, the part of the terminal holding it is shown in a framed window over the chat (**Answer here**) and closed once answered; the same window (**Session start**) shows while a new session starts, until the host hears its first hook (a new `started` field on the open-question lookup, `hookHeard` in the registry; held across a host restart by a mark on the tmux session). Office mode keeps its own grid (`grid_office_v1`, this browser only). A new office cell takes a number no terminal connection still holds (`pastTakenUids`), so a new chat no longer reattaches an earlier conversation. Wording in five locales under `src/i18n/office/`.

### Installed plugins, shared with MulmoClaude (#3642)

- [#3648](https://github.com/receptron/mulmoterminal/pull/3648) — a plugin's private directories (`<workspace>/data/plugins/<name>/`, `<workspace>/config/plugins/<name>/`) now use MulmoClaude's name, `encodeURIComponent(pkg)`, instead of this app's slug (`@scope/pkg` → `_scope_pkg`), so one plugin keeps one state across both apps (today that reaches `@mulmoclaude/google-plugin`'s `state.json`). On first use a directory under the older name is renamed when nothing is at the new name; when both exist the new one wins and the older is left with a warning.
- [#3651](https://github.com/receptron/mulmoterminal/pull/3651) — MulmoTerminal loads the plugins in the workspace ledger, `<workspace>/plugins/plugins.json`, read with MulmoClaude's own code (`@mulmoclaude/core/runtime-plugins`, `^7.4.0`). An installed tool is admitted only when its name is free (a shipped tool keeps its name; the first ledger entry wins a tie) and runs through the same `/api/plugin/<toolName>` route. New tool group `plugins` (server id `mulmoterminal-plugins`, a public id from here on), in `CANVAS_TOOL_GROUPS` and never pre-approved (codex's `plugins` server gets `autoApprove: false`). Routes `GET /api/plugins/runtime/list` and `GET /api/plugins/runtime/:pkg/:version/{*splat}` (MulmoClaude's paths), serving only a loaded `(pkg, version)` from inside its extracted directory; never forwarded to a remote host. `/api/tools` summaries carry `group`. In the browser an importmap maps a plugin's bare `vue` / `gui-chat-protocol/vue` to the host's copies, and its View registers into a reactive registry. Installing needs a restart. Incidental: `getPlugin` uses own-property lookup.
- [#3661](https://github.com/receptron/mulmoterminal/pull/3661) — a guide for installed plugins, `docs/guide/{en,ja}/installed-plugins.md` under Extensions: which folder is the workspace, installing by hand, which cells get the tool (the launch form's **Installed plugins (plugins MCPs)** switch), who asks before it runs per agent (only a Codex cell in a project folder reliably asks; `basics.md` and the README corrected to match), where data lives, every skip message, and writing a plugin. The tool-collision log line now reads `is not offered — MulmoTerminal ships a tool with that name` (or `— a plugin earlier in the ledger already offers it`). The glossary's Canvas heading gets a `{#gui-panel}` anchor.
- [#3678](https://github.com/receptron/mulmoterminal/pull/3678) — `mulmoterminal plugin add <npm name[@version|@tag]> | github:<owner>/<repo>[#tag] [--yes] [--cwd <dir>]`, `plugin remove <npm name>`, `plugin list`, on `@mulmoclaude/core@^7.5.0`'s `installRuntimePlugin` / `uninstallRuntimePlugin`, so both apps write the ledger the same way. The workspace follows the launcher's rule (`--cwd` > `CLAUDE_CWD` > current directory) and the ledger path is printed first. No plugin code runs at install, so a tool-name collision is still refused at start-up rather than at install. No GitHub token is sent. With no terminal and no `--yes`, `add` is refused before any download (exit 2); an unanswered question counts as no.
- [#3684](https://github.com/receptron/mulmoterminal/pull/3684) — **Settings → Models & servers → Installed plugins**: lists the ledger with each entry's tool (or *not loaded yet*, matched by name and version) and the ledger's path; installs in two steps — **Check** downloads and shows name, resolved version, source and the version it replaces without installing, **Install** installs only if the plan computed under the lock is equal to the checked one in every field (otherwise 409, "check again"); **Remove** after a confirmation. Routes `GET /api/plugins/runtime/ledger`, `POST /api/plugins/runtime/install/plan`, `POST /api/plugins/runtime/install`, `POST /api/plugins/runtime/uninstall` behind the same-origin guard, one change at a time, never forwarded to a remote cell. The Settings sidebar labels moved to `src/i18n/settingsTabLabels/<locale>.ts` (no string changed).
- [#3691](https://github.com/receptron/mulmoterminal/pull/3691) — the guide's **Writing a plugin** part now takes an author from the template (which now carries a release workflow, and whose sample returns `data` so a call draws) to an installed plugin: try it with `npm pack` and install the `.tgz` by hand, then publish to npm or as a GitHub release with exactly one `.tgz`. It also says what a different workspace actually lacks (what was installed for MulmoClaude), rather than calling its ledger empty.

### Terminal and conversation

- [#3654](https://github.com/receptron/mulmoterminal/pull/3654) — while you wheel back inside a full-screen agent (one on the alternate screen taking mouse input itself, such as Claude Code with `"tui": "fullscreen"`), a small button at the top centre of the terminal, **Earlier messages in the conversation view**, opens that cell's conversation pane (or reloads it from the latest turn if already open). Driven by the existing scroll debt crossing zero, offered only for agents whose transcript can be read (`common/transcriptAgents.ts`, pinned against the server's readers) and not for a cell moved into a collection's chat. Closes #3650.
- [#3657](https://github.com/receptron/mulmoterminal/pull/3657) — tmux redraws send the mouse-mode reset and re-request in one write; the scroll debt used to be dropped at the reset, so after a width change the send no longer returned to the bottom (#1546) and the button above vanished. The debt is now dropped only if tracking is still off once the write has been parsed (`term.onWriteParsed`). Closes #3653.
- [#3659](https://github.com/receptron/mulmoterminal/pull/3659) — in a cell using tmux copy-mode (Claude Code in its default view), reaching the top of the history shows the same button under the **Viewing history** banner; pressing it leaves copy-mode and opens the conversation pane. The post-input tmux query adds `#{pane_mode}`, `#{scroll_position}` and `#{history_size}` (parsed by `server/infra/process/tmux-pane-mode.ts`), and the `paneMode` frame gains an additive `atTop` (`common/paneModeFrame.ts`). Also fixes #3650's button appearing on any upward wheel in a default-view Claude cell: in copy-mode only the top decides, leaving copy-mode drops the debt counted during it, and the wheel flag must hold for 400 ms before it counts alone. Closes #3649.

### Packaging: the published package runs compiled JavaScript (#3677)

The published package now runs a compiled `build/` under plain Node, `tsx` is no longer a runtime dependency, and the package ships no `server/` or `common/` TypeScript. A git checkout still runs its source through tsx, so a pull needs no build.

- [#3679](https://github.com/receptron/mulmoterminal/pull/3679) — every extensionless relative import under `server/` and `common/` ends in `.js`, as plain Node ESM requires; `test/server/nodeEsmImportSpecifiers.spec.ts` fails on any that does not (static, re-export, dynamic and side-effect imports).
- [#3682](https://github.com/receptron/mulmoterminal/pull/3682) — package files are reached through one resolver (`server/infra/fs/package-root.ts`: the nearest `package.json` named `mulmoterminal`) instead of climbing `..` from `import.meta`, so the paths hold one level deeper once compiled. `test/server/packageRootPaths.spec.ts` permits only depth-independent `import.meta` forms.
- [#3683](https://github.com/receptron/mulmoterminal/pull/3683) — `yarn build` also compiles `server/`, `common/` and the local plugins' server modules into `build/` (`tsconfig.build-server.json`, `scripts/build-server.mjs`), copies the plain files the compiled code loads, and fails when a relative import in the output names no file. Workers use `.js` URLs and add `--import tsx` only when the compiled file is absent.
- [#3686](https://github.com/receptron/mulmoterminal/pull/3686) — `bin/server-launch.js` picks the tree: `server/index.ts` present (a checkout) runs the source through tsx, otherwise `build/server/*.js` runs with no loader; also for `init` and `google`. `files` ships `build/` and, from `server/`, only `server/skills/`, `server/mcp/bridge.mjs` and `server/fix-pty-perms.js`; `common/` and `plugins/` are no longer shipped. `prepack` runs the server build; `tsx` moves to devDependencies. On an npm install the help sources point at `build/server` and `build/common` (comments kept, types gone). Closes #3677.
- [#3689](https://github.com/receptron/mulmoterminal/pull/3689) — the test-only FAQ parser moves from `server/skills/faqEntries.ts` to `test/helpers/faqEntries.ts`, so neither its source nor a compiled copy ships. Closes #3688.

### CI, tests and docs

- [#3645](https://github.com/receptron/mulmoterminal/pull/3645) — the headless-preview harness's `close()` calls `server.closeAllConnections()`: on Node 24 Chrome's preconnected socket kept `server.close()` waiting while the browser was only closed after the harness, which timed out `headlessPreview.spec.ts` on Windows. Refs #3634.
- [#3646](https://github.com/receptron/mulmoterminal/pull/3646) — the `ws` pin added in #3624 is lifted (`dependencies.ws` `^8.23.1`, `resolutions.ws` removed): the Windows hang it was meant to stop was the harness fixed in #3645. Closes #3634.
- [#3694](https://github.com/receptron/mulmoterminal/pull/3694) — `package-smoke` (pack, install into an empty directory, boot, spawn a PTY over `/ws`) runs on Ubuntu, macOS and Windows, and asserts the install has `build/server/index.js` and neither `server/index.ts` nor `tsx`. Closes #3693.
- [#3695](https://github.com/receptron/mulmoterminal/pull/3695) — the #3677 plan notes that `faqEntries.ts` moved out of the package in #3688.

## mulmoterminal@15.1.0 — 2026-11-29

> **Setup guide:** [15.1.0 — Reorder the launcher's directories in Settings](https://receptron.github.io/mulmoterminal/guide/en/v15.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.1.0.html))

### Settings sort-order section: reorder `orderPriority` without renumbering (#3636)

- A new **Sort order** tab under Settings → Projects (`DirOrderSection.vue`) lists the launcher's directories (`rankedLaunchPaths`: reachable presets minus the pinned workspace chip) in launcher order, each with its `orderPriority`, grouped by the thousand (`PRIORITY_BLOCK_SIZE`; negative ranks floor, so -1 is in block -1).
- Up / down swaps two neighbours' values inside a group: two files change and the set of values (gaps, hand-inserted ranks) is untouched; the arrows never cross a group edge. When a swap would leave the order to the launcher's recency (a shared value), the moved row takes a free integer between its new neighbours instead, and with none free the move is not offered.
- The group menu puts a row, or an unranked directory, at the end of a group: last rank + 10, the highest free integer when that would leave the group, or the group's first value when it is empty.
- The rules are pure (`src/components/settings/orderPriorityMoves.ts`): every action returns its `{ path, priority }` writes, and an empty list disables the control. Covered by hand-written cases plus seeded generated-layout properties.
- Writes go to the file that already holds the key, else `.mulmoterminal.local.json`: `PUT /api/dir-config` gains an optional `newKeysTo: "local"`; the per-directory form is unchanged. A swap is two PUTs; if the second is refused the first is written back and the section shows an error.
- Controls stay disabled until every directory has been read, and again while one is re-read after a write (`useDirFieldState`, a new opt-in on `useDirField`); a failed read names the directory and offers a retry.
- Strings for English, Japanese, Korean, Simplified and Traditional Chinese. The ordering guide (both languages), README and the `mulmoterminal-dirs` skill document the section.

## mulmoterminal@15.0.2 — 2026-11-29

> **Setup guide:** [15.0.2 — The chat view's Stop, and two display fixes](https://receptron.github.io/mulmoterminal/guide/en/v15.0.2.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.0.2.html))

The five suspected defects from the #3610 review, each checked before fixing (#3631). Three were real and are fixed; one is real and declined; one was not real.

### Stop is typed by the host, and no host Ctrl-C lands in Claude Code's exit window (#3633)

- The chat's Stop went over the browser's terminal WebSocket; on a closed socket `insertText` only reported a dropped input in the terminal the chat covers, while the chat marked the turn stopped. Stop is now `POST /api/terminal/:sessionId/chat-interrupt` (`chatInterruptPath`), handled by `interruptChatSession` in `session-input.ts`: Escape, then after `CLEAR_BOX_AFTER_MS` a Ctrl-C (Claude only), in the same per-session queue as the chat's sends (`queueOnSession`, extracted unchanged). `ChatView`'s `interrupt` prop returns `Promise<boolean>`; sends and a second Stop wait while it is out, and a failed or refused Stop keeps "Working…" and says so. The browser-side Ctrl-C and `STOP_SETTLE_MS` are gone. The route is listed as never forwarded to a remote.
- Claude Code (read from the 2.1.332 bundle, not observed) clears the box on every Ctrl-C at the prompt and arms an 800 ms window in which a second one exits, whether or not the box had text; typing does not disarm it. A Stop on a turn that had just ended armed it, and the next chat send's clearing Ctrl-C could exit Claude. `ctrl-c-exit-window.ts` holds the predicate; `write-to-session.ts` records the last Ctrl-C per session from browser keys and host writes (not a `\x03` inside a bracketed paste); the chat's and the phone's clears go through `hostMayClearBox`, and Stop's own Ctrl-C also skips inside the window.
- Not a defect: an interrupted turn keeps being read every 1.5 s, which is how a prompt typed in the terminal after an interrupt is found (now pinned by a spec); the claim that a later row brings "Working…" back did not hold across 139 real interruptions.

### The newest reply stays in view; tool blocks keep their open state (#3632)

- Opening the question pane (or a notice, or resizing the message box) shrank the scroller without re-sticking it, hiding the newest reply. A `ResizeObserver` re-sticks to the bottom when the reader was at the bottom (`chatScroll.ts`).
- Tool toggles and the turn `v-for` were keyed by turn index, so evicting old turns moved the open state to other blocks. Keys now come from each turn's start time and first row (`chatTurnKeys.ts`); on agents whose turns carry no time (grok, cursor), two turns opening with the same prompt can still trade keys.
- Declined: two tabs on one cell. A pty has one socket, so a dialog opening after the older tab's chat is up is not surfaced there (a send is still refused by the host). Fixing it needs a per-viewer attention model against the one-socket design.

### Not a defect: an enlarged chat cell's attention

Push fires per Stop regardless of `active` by design, and the sound fires once per Stop whether or not the pane is viewed; the brief unread mark is cleared once the chat has shown the reply, as #3610 intends.

## mulmoterminal@15.0.1 — 2026-11-29

> **Setup guide:** [15.0.1 — Fixes to the chat view](https://receptron.github.io/mulmoterminal/guide/en/v15.0.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.0.1.html))

Four defects in the chat view (#3610) found in review, #3626.

The 14.0.0 and 15.0.0 setup guides gain screenshots of the tab row and the chat view, in both languages (#3629).

### A dialog over an unread mark reaches the chat; the box clear survives idle_prompt (#3628)

- A `Stop` on a cell that is not active leaves `waiting` (the unread mark), and the next `UserPromptSubmit` keeps it. A following `Notification` asked for `waiting: true`, which `nextActivity` treated as unchanged and dropped, so `event` never became `Notification`: the session read `done`, `chatStatusOf` turned that into `working`, and the chat showed "Working…" with no dialog. A Notification that may hold a dialog is now its own effect (`{ kind: "dialog" }`, `dialogEffect` in `activity-flag.ts`), applied by the lifecycle's `raiseDialog`: `nextDialogActivity` (`activity-transition.ts`) writes `waiting: true` under the `Notification` label even over an unread mark, and does nothing only when the session already reads blocked. The covered view frame (`applyViewFrame`) calls it too. The hook route and the codex rollout tail apply effects through one applier, `apply-activity-effects.ts`. `idle_prompt` stays a plain `waiting` raise, so an unread "done" cell does not turn "blocked" after a minute; no new attention sound (the beep needs `waiting` to rise or `working` to drop); push is unchanged.
- The clear gate before a chat send (`session-input.ts`) required `lastHookEvent === "Stop"`; after about 60 s Claude's `idle_prompt` Notification replaced it, and a draft left in the terminal's box was sent joined to the chat message. The rule is now `inputBoxFreeAfter` (`server/session/input-box-free.ts`), accepting `Stop` and `IDLE_PROMPT_EVENT`.

### A message sent mid-turn stays; the message box takes focus only when asked (#3627)

- Claude writes a mid-turn prompt as `queue-operation` / `attachment` records with no `message`, so the transcript fold shows nothing for it, and the chat's single `pending` echo was dropped on the next transcript change. The echo is now a list (`chatPending.ts`): an entry is retired by a new user row with its text, counted against the matching rows that existed at send time (so earlier identical words and repeated sends retire one row at a time), by the turn ending, by Stop or by a session change; a read that started before the send cannot retire it. Drawing the queued records as bubbles was left out: it is a server fold change the phone also reads, and the same records carry subagent hand-backs.
- `ChatView`'s `onMounted` focused the message box, so un-zooming or reloading with several chats put focus in whichever mounted last. A `focusOnMount` prop (`chatFocus.ts`) focuses only the enlarged cell or a mount caused by the user's own toggle (`setChatMode(true)` raises a one-tick flag).

## mulmoterminal@15.0.0 — 2026-11-29

> **Setup guide:** [15.0.0 — A chat view over a Claude cell](https://receptron.github.io/mulmoterminal/guide/en/v15.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v15.0.0.html))

### A chat view over a Claude cell's terminal (#3610)

A chat button on a Claude cell's header (row 2, left of `+`) draws the same session as a chat over the terminal (`src/components/ChatView.vue`): the conversation above, read from `/api/transcript/view` and followed while a turn runs, and a message box below (Enter sends, Shift+Enter adds a line, an IME's confirming Enter does not send). The terminal stays mounted and connected underneath; **Terminal** puts it back, and the choice and the draft are kept per cell. The host types a message (`POST /api/terminal/:id/chat`) and checks for a pending dialog right before the paste and again before the Enter, refusing with 409 `dialog-open` so the text stays in the box; for that reason the chat is offered on this machine's Claude cells only and the route is never forwarded to a remote host. **Stop** sends Escape without focusing the terminal, then one Ctrl-C to empty Claude's input box, ordered against a following send; an interrupted turn fires no hook, so the view remembers the press until the next send. An AskUserQuestion is answered with an embedded `QuestionPane` through `/api/question/:id?surface=chat`, whatever `questionPaneEnabled` says; any other dialog is announced with **Open terminal**. A terminal covered by the chat reports itself as not viewed (`Terminal.vue`'s `covered` prop), so a permission prompt in an enlarged cell still surfaces. `unknown` transcript rows are not drawn in the chat. Tips in five languages, README and `features.md` (en/ja). Server parts need a server restart.

### A per-remote token on a port of its own (#3622)

Closes #3620, part of #3506, inactive unless configured. With `~/.mulmoterminal/remote-token` and `gatewayPort` in `config.json`, a remote opens `127.0.0.1:<gatewayPort>` (`server/backends/hostGateway/tokenPort.ts`), a gate in front of the usual port: every request, terminal upgrade and `/ws/pubsub` handshake needs `x-mulmoterminal-token`, compared in constant time, and is replayed without it to the usual port; anything else gets a 401. The usual port stays tokenless because the remote's own hooks, MCP bridges and skills reach it over the same loopback address. One setting without the other is a startup warning and no port; a server bound beyond loopback refuses to open it. `mulmoterminal remote-token [--new]` writes the token (mode 600) and prints the config lines. On the Mac, `remoteHosts` entries take `token`, sent on all five connections to a remote (a browser-supplied header of that name is dropped); a 401 from the probe is a new host state, `token-refused`, explained in the launch panel in five languages. The token is never sent to the browser or logged.

## mulmoterminal@14.0.0 — 2026-11-29

> **Setup guide:** [14.0.0 — The screen tabs without a Grid tab, and a reorganized guide](https://receptron.github.io/mulmoterminal/guide/en/v14.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v14.0.0.html))

### The screen tabs no longer start with a Grid tab (#3621)

Closes #3619, from user feedback. The strip under the toolbar (#3578, #3600) began with a terminals button that duplicated the toolbar's **Grid view** button (highlighted while the grid is in front) and the `screen-toggle` key, and read as if the grid were one of the screens. `ScreenTabs.vue` drops it and separates tabs with a right border; `showTerminals` in `useScreenTabs.ts` is no longer exported, since only closing the last tab uses it. `features.md` (en/ja) says the grid has no tab.

### Remote cells draw collection and accounting cards from their host, read only (#3602)

Part of #3506, inactive unless remote hosts are configured. The gateway forwards `GET /api/collections/:slug/detail` (carrying only `project`, `:slug` one safe segment) and `POST /api/accounting` limited to the read actions (`getBooks`, `getAccounts`, `getJournalEntries`, `getOpeningBalances`, `getReport`, `getTimeSeries`); a route can now name which body field `bodyKinds` reads (`bodyKindField`). On a remote cell the collection card reads `fetchCollectionDetail` on the host in the project the host stamped on the card and declines writes, lists, views, chat launches, pins and navigation, and `reconcileShortcuts` is a no-op so this machine's pins are never compared against the host's collections. `withAccountingHost` gives the accounting View a host whose `apiCall` goes through `/remote/<id>/`. Both registry entries set `onRemote: drawnAsIs`. `@mulmoclaude/collection-plugin` 7.2.0, `@mulmoclaude/accounting-plugin` 6.1.0 and `@mulmoclaude/core` ^7.3.1. The route census walks routers a package mounts itself.

### The guide, reorganized and reread (#3604, #3606, #3608, #3609, #3612, #3614, #3615, #3616, #3617, #3618)

- The side menu groups each language's pages into Essentials, Terminals and agents, Settings, Extensions, Comparisons and ChangeLog: category pages with `has_children`, every page reparented with `grand_parent`, numbered within its category (#3608, closes #3607). `test/docs/guide-nav.spec.ts` pins each language's categories and their order, a numeric `nav_order` on every page and no two pages sharing a place in a category (#3608, #3609). `CLAUDE.md` says a release page goes under ChangeLog, and its `nav_order` command extracts the number before sorting.
- A page of its own for cell order: the three orders by their menu labels, the attention ranking, ranking a project in Settings or with `orderPriority`, launcher chips, worktrees at rank + 1, troubleshooting (#3604, closes #3603).
- The feature list is grouped by area with sub-headings and carries no release versions; its spec refuses any `vX.Y.Z` on the page, and the `mulmoterminal-help` skill answers "since version X" from the ChangeLog (#3606, closes #3605).
- Token rotation is no longer called beta (page, index, feature list, README, the `mulmoterminal-model` skill), sits under Essentials, and is titled for the reader (#3612, closes #3611). `accounts` stays beta.
- Every living page was reread against the app, one PR per category (#3613): wrong facts fixed (among them what the app adds under `~/.claude/`, what goes through our server, the More features menu, the default cell order, GUI tools in a project cell, chips replacing rather than merging, Models and backends not being read-only, hand edits taking effect with **Reload config file**), Japanese pages given the labels the Japanese UI shows, repeated explanations replaced by links, and release-history asides, PR numbers and internal names removed (#3614, #3615, #3616, #3617, #3618). Dated release pages are unchanged.

## mulmoterminal@13.12.0 — 2026-11-28

> **Setup guide:** [13.12.0 — A tab for each collection and feed you open](https://receptron.github.io/mulmoterminal/guide/en/v13.12.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.12.0.html))

### A tab per opened collection and feed, beside the index tab (#3600)

Closes #3598. The screen tabs from #3578 keyed on the screen alone, so opening a second collection rewrote the one Collections tab. A tab now has a key: index routes and every other screen keep the screen, while `collectionDetail` / `feedDetail` are item tabs keyed by screen + project + slug (two projects' `/collections/tasks` are different collections, as in `pageKeyFor`). A new item tab goes after the last tab of its screen, an index tab before its screen's first item; revisiting a key moves that tab's path instead of adding one (`screenTabsModel.ts`). Item tabs take their title and icon from the list the index already reads (`/api/collections/list`, `/api/feeds`, with `?project=`) and show the slug until it answers (`screenTabItemLabels.ts`, `useScreenTabItemLabels.ts`): a list is read when a visit shows one of its tabs and on every visit until it has answered once; an answer replaces the previous one so renames and deletions arrive, a failed read keeps the last answer, and a visit during a read is owed one more read when it settles. Lookups use `Object.hasOwn`, so a slug such as `constructor` does not read the prototype. Rooms and Blueprints keep one tab each, since their sidebar would add a tab per click.

### The Library asks whether a check can enforce a rule before drafting it (#3596)

Closes #3595. Before the bundled `mulmoterminal-library` skill drafts a `CLAUDE.md` rule (`promote rule`, `repeat rule`, a tidy-up's `move`), it asks whether something that runs could hold it instead, strongest first: the structure, a type, a lint rule or CI check, a test, and the rule last. When one fits, the first candidate is an issue (or plan) for that check naming where it goes, the real mistake it must catch and what it must let through; the rule is offered only for what the check cannot hold. The Library entry in `features.md` (en/ja) says so.

### Library Resume asks who holds a conversation the capped list does not reach (#3601)

Closes #3343. Resume read `/api/sessions`, which is capped at the newest `SESSION_LIST_LIMIT` transcripts, and treated "not listed" as "free", so a conversation idle in another tab or device could be reopened by id and its original client sent `superseded`. `GET /api/sessions/occupancy?id=<id>` answers `attached` / `runningKey` for one id with no cap, built by the same `sessionOccupancyOf` as the list rows. The Library asks it only when the list was read and does not name the conversation (`needsOccupancy`); `libraryResume` refuses a held one, resumes a free one by `runningKey ?? id`, and resumes nothing on an unread answer or one about another id. The route is `NEVER_FORWARDED` for remote hosts.

### A review finding holds the verdict only with evidence (#3591)

Closes #3590. The bundled `mulmoterminal-review` skill gives a finding a sixth part, Evidence: a run (command and output), a static proof (the real entry point and caller and the code fact that makes the result wrong), or a quoted rule beside the contradicting line. A finding without it is reported as `UNVERIFIED` and counted as N, so it does not block LGTM; a REOPENING needs evidence too. `reviewPrompt()` in `server/routes/reviewLoop.ts` lists N beside P1/P2/P3, pinned by a spec.

### Remote cells draw more Canvas cards from their host (#3592, #3597, #3599)

Part of #3506, inactive unless remote hosts are configured. A remote cell's Canvas now draws documents (`presentDocument`), HTML pages (`presentHtml`), inline charts (`presentChart`), models (`presentShapeScript`), spreadsheets (`presentSpreadsheet`) and stories (`presentMulmoScript`) from the cell's host, read only. GuiPanel provides the card's host (`PLUGIN_HOST_KEY`) and the plugin runtime sends a remote card's dispatch to `/remote/<id>/api/plugin/<tool>`, opening none of this machine's `plugin:*:file:*` channels. The gateway forwards a plugin POST only when its `kind` is a listed read (`pluginReads` / `bodyKinds`), refusing saves, exports, generation, uploads and the agent's own call with 400; `kindFields` lists the fields a kind may carry, so a story's `save` that only reopens it passes and one carrying a script or beat does not. Movie and PDF bytes go through the byte proxy with the story's `root`.

### A skill for verifying a change in a running MulmoTerminal (#3594)

Closes #3593. Repo-local `.claude/skills/verify-mulmoterminal` with `scripts/verify-scratch.ts start | doctor | stop`: it starts the launcher from this checkout on a scratch HOME and explicit port, computes the tmux socket from that HOME with the server's own `homeScopeSuffix`, signals a process only once it is identified (recorded start time, command, log, instance entry, process group), and stops tmux only through the computed socket. `drive-shell.mjs` opens a Shell cell, types a marker and screenshots it. The decisions are in `scripts/verify-scratch-plan.ts`, pinned by a spec.

## mulmoterminal@13.11.0 — 2026-11-28

> **Setup guide:** [13.11.0 — Tabs for the screens you opened, and Japanese input that no longer doubles](https://receptron.github.io/mulmoterminal/guide/en/v13.11.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.11.0.html))

### Feature-menu screens are kept after the first open (#3576)

Part 1 of #3575. Rooms, Library, Blueprints, Skills, Processes and Usage are built on the first open and only hidden on close (`v-if="everOpened" v-show="open"`), so a reopen shows search text, selection, scroll and the conversation being read at once and re-reads in the background. `src/composables/overlayVisibility.ts` gives components under a kept screen `whileOverlayVisible` / `onOverlayShownAgain` (start and stop work, re-read on re-show) and `heldWhileClosed` (route-derived state does not switch while hidden); `overlayLastPlace.ts` returns a plain open of Rooms or Blueprints to the last place inside it. Every component under a kept screen re-reads when shown again, starts nothing while hidden, and drops an older answer arriving after a newer one. Also: Escape in the Library search no longer clears the field before the screen closes, `usage` joins `OVERLAY_ROUTES`, and a Blueprints answer typed for one step is cleared when the step changes.

### Keys for the Library, Processes and Usage screens, and `screen-toggle` (#3577)

Part 2 of #3575. New actions `screen-library`, `screen-processes` and `screen-usage` (keymap bindings and `run: "action"` header buttons; Library also gets a command-palette row), and `screen-toggle` (`src/composables/screenToggle.ts`): on a screen it goes back to where the screen was opened from, elsewhere to the screen opened last with its full path and query, and before any screen was opened it refuses. `useGridKeys` now leaves a keydown already `defaultPrevented`, which had made `screen-toggle` undo itself within one keypress. Labels in all five locales; `config.md` (en/ja) and the `mulmoterminal-keys` skill list the new actions.

### Tabs for the screens opened so far (#3578)

Part 3 of #3575. While a full-screen screen is in front, a strip of tabs under the toolbar lists every screen opened since the page loaded, Grid view first; a tab returns to its screen where it was left and × forgets it, the next (else previous, else the grid) coming to the front. `screenTabsModel.ts` is the pure model (a screen's sub-routes are one tab; the worklog is the Wiki's tab), `useScreenTabs.ts` records visits through `router.afterEach`, and `ScreenTabs.vue` draws them. Screen roots start at `top-(--screen-top)`, lowered by `:root:has([data-screen-tabs])`, so no screen knows about the strip. `returnToPlace` is shared by the tabs and `screen-toggle`.

### Late review findings on the kept screens (#3587)

Closes #3585. CodeRabbit findings on #3576 / #3577 that were merged without triage, checked against main and fixed with one spec each: Blueprints new build no longer puts a default back over a cleared answer and drops answers the new questions do not accept; the run view clears its draft when the question is asked again; spec review separates read and send errors; targets say so when a re-read fails over an empty list; skill eval and the Library list wait for an outstanding read before polling; Library marks and memory saves outdate stale reads; a skill removed during an edit is dropped when the edit ends; the Library changed-files diff stays until both sides answer. The guides and keys skill say `screen-toggle` single keys work on every screen, two-key sequences only on the grid.

### A bare Cmd during an IME composition no longer sends the text twice (#3586)

Closes #3584. xterm 6.0.0's `CompositionHelper.keydown` commits the open composition for any keydown outside keyCodes 20/229/16/17/18; Meta (91/93) is missing, so a Cmd press while composing sent the text once immediately and again on `compositionend` (xtermjs/xterm.js#6244, open upstream). A common trigger is Karabiner's "Cmd alone sends 英数/かな" rule. The terminal's custom key handler now asks `xtermImeKeyVerdict` (`src/composables/imeComposition.ts`) first: `false` for a composing `keydown` with `key === "Meta"` (`composingMeta.ts`), which xterm returns on before its composition helper runs, and `true` for the existing #1353 Safari confirmation. No `preventDefault`, so the IME still receives the key. Remove once an xterm release fixes the modifier list.

### GridView.vue back under max-lines (#3589)

Closes #3588. #3580 and #3581 each fit, but together put `src/components/GridView.vue` one code line over `max-lines`, so lint was red on main. The pure `drawChannelOf` helper moved beside `sessionChannelOf` in `src/components/remoteCell.ts`, unchanged, with a spec.

### Remote hosts groundwork (#3562, #3567, #3568, #3571, #3572, #3573, #3574, #3579, #3580, #3581, #3582, #3583)

For #3506, which is still open. Work toward a feature that is not ready yet; it is inactive unless configured and not documented yet.

## mulmoterminal@13.10.0 — 2026-11-27

> **Setup guide:** [13.10.0 — Two new themes, Okamoto Taro and Pink](https://receptron.github.io/mulmoterminal/guide/en/v13.10.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.10.0.html))

### Built-in themes Okamoto Taro and Pink (#3570)

Closes #3569. Two built-in themes join Midnight / Nord / Daylight / Solarized Light: `okamoto` (dark: near-black ground, vermilion accent, strong primary ANSI colours) and `pink` (light: pale pink ground, white panels, deep rose accent). Each has its id in `THEME_IDS` (`common/themeIds.ts`), a `THEMES` entry with all sixteen ANSI colours (`src/composables/useTheme.ts`), and a `:root[data-theme]` block with every token (`src/style.css`). Text, muted text, accent, and on-accent over both the accent and its hover clear 4.5:1, and so does every terminal foreground colour, ANSI black included, since xterm draws SGR 30 text in it.

New tests: `test/scripts/style-theme-blocks.spec.ts` (every built-in has a complete stylesheet block), and in `useTheme.spec.ts` a palette sets none or all sixteen ANSI colours, and every terminal foreground colour clears 4.5:1 apart from a shrink-only list of what already fell short (twelve Solarized accents, Daylight's `brightCyan`).

`okamoto` and `pink` become reserved, so a user-defined theme with either id is dropped on load, as `midnight` is. The Settings theme intro no longer counts the built-ins, in all five locales.

## mulmoterminal@13.9.0 — 2026-11-27

> **Setup guide:** [13.9.0 — Your own git commands no longer collide with MulmoTerminal](https://receptron.github.io/mulmoterminal/guide/en/v13.9.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.9.0.html))

### Background git reads take no optional lock (#3564)

Fixes #3556. `git status` refreshes a stale index and writes it back under `.git/index.lock`, and git does not wait for that lock, so a user's `git add` / `commit` / `switch` landing during one of the server's polls (dirty count, Files tree status, worktree checks) failed with `index.lock: File exists`. `git()` in `server/git/worktrees.ts` now spawns every child with `GIT_OPTIONAL_LOCKS=0` (`server/git/git-env.ts`), and so does the shared-app stamp in `server/backends/sharedApp/context.ts`. Only optional locks are dropped; the mandatory locks of real writes (`worktree add`, `checkout`, `fetch`, `update-ref`) are unchanged.

### Files tree follows a file the host opened while the pane was starting (#3563)

Fixes #3557. A path clicked in terminal output while the Files pane was closed opened the file but left the tree folded: the file came to the front while `start()` was still listing the root, so following only scrolled. `FilesPane.vue` records the path the host last asked for (`hostOpenedPath`), and `useFilesReveal` starts following with `showInTree` when the tab in front is that path; otherwise it scrolls only, as before.

### Antigravity plan approval opens its own turn (#3560)

Fixes #3559. Approving a plan in Antigravity's UI writes a `USER_INPUT` step with an empty `<USER_REQUEST>`. `antigravityPromptText` (now its own pure file) takes the first `<USER_REQUEST>` with text and falls back to what agy wrote outside its blocks, so the conversation view opens a turn at the approval and the last turn / finished-turn push carries it as the prompt.

### Transcript turns in a mid-file read (#3554)

Fixes #3553, follow-up to #3550. A read that starts partway through a Claude transcript (the conversation view's byte window and older pages, the latest-prompt, last-turn, current-turn-reply and prompt-history tails) begins with the open turn unknown (`windowTurnBoundary`): a submitted record (`promptSource`) opens a turn, an unsubmitted meta record opens none, and a `<command-…>` record ends the unknown state. Reads from the file's start keep the #3550 rule.

### What's new dialog (#3566)

For #3565. The dialog opens with "MulmoTerminal {version} is out!" and a short thank-you note asking users to spread the word, in all five locales.

### Remote hosts groundwork (#3511, #3513, #3518, #3520, #3522, #3523, #3524, #3527, #3528, #3533, #3534, #3535, #3536, #3537, #3539, #3543, #3547, #3549, #3551, #3552, #3555, #3558)

For #3506, which is still open. Work toward a feature that is not ready yet; it is inactive unless configured and not documented yet.

### Dependencies (#3561)

Library and tool versions updated.

## mulmoterminal@13.8.2 — 2026-11-26

> **Setup guide:** [13.8.2 — A conversation moved to the background stays in view](https://receptron.github.io/mulmoterminal/guide/en/v13.8.2.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.8.2.html))

### Conversations moved to the background (#3540, #3545)

For #3538 and #3544.

- `SessionStart` with `source: "fork"` (Claude Code 2.1.332, sent by the process ← forks the conversation into) is a new conversation move, `follow`: the cleared mark records the forked id as its successor and keeps the boundary it already had, so every `transcriptIdOf()` reader (activity timeline, conversation pane, header reply, title, push) and the respawn follow the new id. The header and title are left alone. The FAQ entry for #1812 says so (en / ja).
- `speaksForConversation()` keeps `SessionEnd` and `SessionStart` `startup` from re-learning claude's own id (`claudeSessionIds`). Claude Code's pre-warmed background spare posts `startup` under the cell's hook header with an id of its own, and every process posts `SessionEnd` at teardown in no fixed order; the prompts pane reads that id ahead of the mark's successor.

### Transcript turns (#3550)

For #3546.

- A user record opens a turn by one rule, `opensTurn()`: a meta record (`isMeta`: a skill's body after a Skill call, a pasted image's note) opens one only under a `promptId` other than the open turn's. Conversation turns, last turn and current-turn reply, latest prompt, current-turn tool names, user-turn counts, the prompt-history fallback, the title window, the conversation view and the Library index all use it, and the conversation view renders nothing for a meta record that opens no turn.

### Skill evaluation (#3531, #3532)

For #3529 and #3530.

- An improvement is compared with the measurement it was written from by the summary's own rule: better or worse only when the with-skill pass-rate gap exceeds either run's spread and one task's worth, otherwise no evidence, pending when either run has nothing to compare. The panel names the tasks it passed less often, and the next step points at Adopt only for better.
- The summary lists use tasks that pass every time with and without the skill (`passesEitherWay`); the result names them and the per-task table marks them. The drafting skill asks for tasks an agent without the skill is likely to get wrong.

### HTML plan skill (#3542)

For #3541.

- `mulmoterminal-html-plan` checks for `presentHtml` first and, without it, stops and names switching Canvas on in the launcher's MCP toggles and **Restart the agent**, ruling out posting to `/api/mcp/…`, writing a file or opening a browser. `mulmoterminal-data-analysis` uses the same recovery wording.

### Development (#3548)

- Code jscpd flagged is shared: `exchange-fold.ts` for the copilot / Antigravity / Grok last-turn readers, `toolCallRow` / `proseThenCallRows` in `transcript-view.ts`, `mountProjectsRead` for two Library routes, `LibraryBackButton.vue`, and one header list in the usage retrospective.

## mulmoterminal@13.8.1 — 2026-11-26

> **Setup guide:** [13.8.1 — Skill evaluation you can rely on, and its guide](https://receptron.github.io/mulmoterminal/guide/en/v13.8.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.8.1.html))

### Skill evaluation fixes (#3512, #3516, #3510, #3517, #3495, #3526)

For #3507, #3514, #3509, #3515, #3491 and #3525.

- A run whose agent or grader ends with `terminal_reason: "api_error"` (claude cannot reach the model, e.g. an expired login) stops the evaluation: it ends `interrupted` with claude's message as the reason and is not a baseline, instead of finishing `done` with every attempt failed.

- The drafting cell is spawned with `--allowedTools` `Write` / `Edit` rules for its own evaluation folder, so accepting its plan with auto mode can no longer have Claude Code's classifier refuse the save. A rule is made only for a folder directly under the evaluations root, with no glob character, comma or parenthesis in its path, that is not a link elsewhere; a root behind a link is named both as written and as resolved. The bundled `mulmoterminal-skill-eval` skill saves with its file tool, not a shell command.
- Rubric items are graded by what they mean, so a result saying the same thing in other words passes; drafting is told the same.
- The improvement writer keeps rules its tasks do not exercise and writes its note in the skill's language.
- The drafting cell's first turn carries the screen's locale (`reply in <language>`), checked against the blueprint language table.
- A set's hash covers each task's starting files under `files/`, so editing one makes earlier measurements stop counting for the current tasks (baseline, list mark, next step, adopt, reused runs).

### Library promote cells (#3521)

For #3519.

- The bundled `mulmoterminal-library` skill ends its plan by asking for **Yes, manually approve edits** and stops, naming what was and was not written, when a write is refused. Allow rules do not apply under `~/.claude`, so #3512's approach cannot cover these writes.

### Windows file identity (#3497, #3500)

For #3496 and #3498.

- File-identity checks use bigint stats (`dev:ino:size:mtimeNs`), since a number `ino` loses the low bits of a Windows 64-bit id: memory Trash restore, a minted MulmoScript movie/PDF, a shared app's `app.json` before its rename, and the own-folder trust cache key.

### Development and docs (#3501, #3508, #3502, #3494, #3505, #3492)

For #3499, #3503, #3493, #3504 and #3489.

- Under `yarn dev`, the backend redirects browser page requests to the Vite port instead of serving a stale `dist/`.
- New guide page `skill-eval` (en / ja); the issue-to-merge page's screenshots are retaken from the current UI with a board card.
- Test fixes: the MulmoScript watch spec stages and renames the plugin's own write; the containment property spec lists only inside its own tree; the own-cwd route spec clears an inherited `CLAUDE_CWD`.

## mulmoterminal@13.8.0 — 2026-11-25

> **Setup guide:** [13.8.0 — The issue-to-merge guide, and skill evaluation you can follow](https://receptron.github.io/mulmoterminal/guide/en/v13.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.8.0.html))

### A guide page for issue to merge (#3487)

For #3475.

- New guide page `issue-to-merge` (en / ja): the roles, setup (`review`, a workspace cell, `gh`, `maxIssueSessions`, the clone being a launcher directory), handing over one issue or several, the lines each session receives, when the user is needed, codex's grants, cleanup and troubleshooting, with screenshots of a real run. Linked from the index, the feature reference and the two config sections.

### Skill evaluation you can follow (#3476, #3477, #3478, #3479, #3480, #3481, #3482, #3484)

For #3465, #3466, #3467, #3468, #3469, #3470 and #3472.

- **Draft test tasks** hands the drafting cell the transcripts of the newest conversations that used the skill (`skillConversations` in the Library index; for a folder's skill, only conversations in that folder), and `mulmoterminal-skill-eval` drafts tasks from the user's real requests, stripped of names, paths and anything private, and says which came from them. With no Library answer, drafting is unchanged.

- The Skills list marks each evaluated skill with the verdict on its current text and tasks (**helps**, **makes worse**, **no difference**, **no verdict**, **not measured**), and **Needs attention** narrows it to the ones not helping, not measured, or used without tasks. Marks come from `GET /api/skill-evals/marks`, which reads the evaluation folders rather than the catalog.
- The evaluation panel picks one next step (draft, measure, improve, adopt, find the cheapest model, or nothing) from the overview, highlights its button and says why.
- An improvement is shown as a diff against the SKILL.md it was written from, in the CodeMirror merge view the blueprint screen uses; the whole text stays one click away.
- Earlier results show pass rates with and without the skill and open to their full result; a row that measured another SKILL.md is marked. `GET /api/skill-evals` returns `skillHash`.
- An improvement run measures with the skill only and reuses the measurement's runs without it, marked `reusedFrom`; what a run spent counts only its own attempts.
- The improvement writer may change only SKILL.md, and the improvement is measured as the skill's snapshot with that one file replaced, so **Adopt** installs what was measured. An adopted improvement's measurement is the baseline for the next one.

### Codex grants survive a cold resume (#3471, #3474)

For #3464 and #3473.

- The sandbox grants a server-started codex gets (network, the worktree's git metadata, `approval_policy="never"`) are recorded per session id in `~/.mulmoterminal/codex-session-grants.jsonl` and applied again on every later spawn of that id, so a resumed implementer can still reach GitHub and commit. A conversation resumed under its rollout id inherits nothing.

### Conversation pane in the app's language (#3483)

For #3342.

- The Conversation pane's title, speaker labels, status, paging and clipped-output notices are translated in all five locales.

### Library marks lock on Windows (#3490)

For #3488.

- Releasing or taking over the lock on the Library's marks (pins and names) retries moving it aside while Windows answers `EPERM` / `EBUSY` / `EACCES`, instead of treating that as already gone and leaving the lock until it went stale.

### Tests (#3486)

For #3485.

- Spawn specs wait for every session-state write queue before removing their temp `HOME`, which made them fail now and then with `ENOTEMPTY`.

## mulmoterminal@13.7.0 — 2026-11-25

> **Setup guide:** [13.7.0 — Hand an issue to an agent, and measure your skills](https://receptron.github.io/mulmoterminal/guide/en/v13.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.7.0.html))

### Sessions that talk to the sessions they started (#3405, #3406)

For #3404.

- New host tools `sendToSession { session, message }` (types into a session the caller started and presses Enter) and `waitForSessionReply { session, waitSeconds? }` (waits for that session's answer to that exact send; each send is tagged so a repeated message is not matched to an older reply).
- `spawnBackgroundChat` takes an `agent` and records the caller as the new session's parent; only the parent may address it. Its `hidden` description is corrected.
- Sends are refused while a question dialog is open; a dialog that opens between paste and Enter is reported as text left in the input. Line breaks arrive as spaces. Parentage is kept in memory, so a restart forgets it.

### A server-driven review loop (#3408, #3410, #3429, #3430, #3431, #3412, #3439)

For #3407, #3409 and #3425.

- `.mulmoterminal.json` accepts `review: { reviewer, maxRounds, requiredLgtm, skill }` (defaults codex, 10, 1, `mulmoterminal-review`). Any invalid field drops the whole block, so a typo never becomes a reviewer; muse cannot review because its replies cannot be read back. Worktrees inherit it. The `reviewSettings` tool and a Review row in Settings → Directory settings show it.
- `requestReview { repo, pr, reviewer? }` runs one round: it checks the caller, the declaration, the PR and the round limit, sends the reviewer a request the server builds, and returns at once; in the background it reads the verdict (`REVIEW VERDICT:` as well as `CODEX VERDICT:`), re-reads the head and CI, and types the result into the author, including whether the merge condition is met. It never merges.
- Without `reviewer`, MulmoTerminal starts the declared reviewer as a visible cell in a worktree detached at the PR head (`~/.mulmoterminal/review-worktrees/`), reuses it for later rounds and moves it to the new head. `endReview` closes the cell and removes the worktree.
- The author is told once per round, with the reviewer's cell, when the reviewer stops on a question or permission prompt.
- New bundled skill `mulmoterminal-review`: one complete round, every finding with severity, site, sibling sites and the smallest fix, UNVERIFIED for what could not be run, and the verdict line first.
- The GitHub board's badge reads **Verdict N** instead of **Codex N**, and a card is marked **Ready to merge** when the repository declares `review`, the newest push has the required LGTMs and CI passed, by the same rule as `requestReview`.
- This repository declares its own review settings.

### Issue to merge, and dispatching issues (#3411, #3416, #3417, #3418, #3433, #3441, #3447)

For #3409, #3413, #3428, #3440 and #3446.

- New bundled skill `mulmoterminal-issue-to-merge`: read the issue, ask only what is open, implement on the worktree's branch, open a PR, run rounds through `requestReview`, and merge only once the merge condition is met with CI re-checked. The repository's own rules win over its defaults.
- `startIssueSession { repo, issue, agent }` cuts the issue's worktree and starts an implementer (claude, codex or copilot) there as a visible cell running that skill. New global key `maxIssueSessions` (1–8, default 2) bounds them machine-wide.
- A server watch types a `[startIssueSession]` line into the starter when the implementer's PR merges or closes, its session ends, or it stops on the user. `sendToSession`, the review request and queued deliveries now also hold while a permission prompt is open.
- New bundled skill `mulmoterminal-dispatch-issues` hands the issues the user named to implementers until the limit refuses, starts the next as one merges, and tells the user about the rest; it never answers for an implementer and never merges.
- `closeIssueSession { session, force? }` closes an implementer's review loops, its cell, and its local worktree and branch (kept, with the reason, when it holds uncommitted or unpushed work). The watch does this automatically once the PR merges or closes.
- A cell the server asked to close leaves the grid instead of staying as `[session ended]`.
- The watch ignores a PR from an earlier attempt that ended before this one started, and implementers keep the issue branch.

### Codex started by the server runs unattended (#3452, #3455, #3461)

For #3451, #3454 and #3459.

- A codex implementer or reviewer started by MulmoTerminal gets sandbox network access, write access to its worktree's git metadata (not the clone's config or hooks), and `approval_policy="never"`, so a refusal returns to codex as a failure instead of a prompt nobody watches. Codex cells the user opens are unchanged.

### Skill evaluation in the Skills viewer (#3442, #3443, #3450, #3456, #3460)

For #3437, #3438, #3448, #3453 and #3458.

- Each skill row shows how many Claude conversations used it, and the detail the last use, from the Library index (`GET /api/library/skill-usage`). No cost figure, since a conversation's cost is not the skill's share.
- **Does it help?** runs each test task with and without the skill, isolated in a temp directory, and reports pass rate, cost per pass and a verdict that says "helps" or "hurts" only when the gap exceeds the no-skill spread. Data lives under `~/.mulmoterminal/skill-evals/<skill>/`. New bundled skill `mulmoterminal-skill-eval` drafts the tasks for the user to approve.
- **Improve and measure** writes a candidate SKILL.md from the latest measurement and measures it on the same tasks; **Adopt** backs up the current one and installs it, refused if anything changed since. Plugin and bundled skills are view-only.
- **Find the cheapest model** runs the tasks on a `ladder` of models, cheapest first, and stops at the first that passes everything. It writes nothing to config.
- On Windows a briefly locked run record no longer ends a measurement; saves report whether they landed, the final one is retried, and an interrupted run says why.

### Surviving a full disk (#3426, #3432, #3415)

For #3424, #3427 and #3414.

- An agent started under the exit recorder that leaves no record keeps its cell with a red banner, instead of tmux's exit 0 being read as a clean `/exit` that closed every cell.
- The grid layout is mirrored to `~/.mulmoterminal/grid-layout.json`, and a grid that loads empty offers the saved cells in a Restore / Dismiss bar; nothing is written until the user answers, and cells another tab shows are left out.
- Saved launcher directories are checked on load and when the launch panel opens: a deleted one is hidden at once and removed from `config.json` a day later; one that may only be unreachable is hidden until it is back. Settings still lists every saved entry.

### Dependencies and docs (#3419, #3436, #3422, #3445, #3457, #3463)

- Dependency update; jinglescript 1.5.1 renders files again, under the calling session's `jinglescript/` folder (#3435).
- README's API table lists the new session, review and issue tools and the codex approval behaviour (#3421, #3444, #3449, #3462).

## mulmoterminal@13.6.0 — 2026-11-22

> **Setup guide:** [13.6.0 — Send a turn to the terminal beside you](https://receptron.github.io/mulmoterminal/guide/en/v13.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.6.0.html))

### Send a turn to a partner terminal, as header / keymap actions (#3398)

For #3397: the SEND direction of the handoff, with the human still the one who presses Enter.

- Four cell actions that a `run: "action"` header button, a `keymap` binding and the command palette can name: `terminal-send-turn` (this cell's last exchange, pasted into the partner), `terminal-send-since` (this cell's exchanges since its last relay to the partner's directory, the #3389 marker store in the other direction), and `terminal-bring-turn` / `terminal-bring-since` (the existing pulls).
- **Partner** = another readable agent cell in the same directory, or inside any worktree of the same repo (`relayPartners.ts`). One is acted on, several open Talk to another terminal…, none shows a message on the cell. `/api/worktrees` is asked only when some terminal is outside this cell's directory.
- **After a send** the partner is brought forward and takes the keyboard (`gridSessionJump.goToSlot`), the reason #574 had moved the handoff to pull. Nothing is submitted.
- **No echo**: a prompt that is itself a pasted handoff is reduced to what the human typed after its last `--- end ---` (`relayed-prompt.ts`), and dropped if empty; applies to bring as well. Fingerprints still hash the raw prompt, so existing marks stay valid.
- **The origin label carries the branch** (`codex · feat/x`), since a partner in another worktree does not have the sender's files.
- Talk to another terminal… rows gain the send-turn and send-since buttons.

### A built-in send button on each terminal (#3400, #3401)

For #3399: a button nobody has to configure, so the hand-off is found at all.

- Row 2 of an agent cell's header shows a send button naming its partner (`codex #4`), or how many there are (`2 terminals`, which asks). It runs `terminal-send-turn`, and is shown only while the cell's conversation can be handed on and a partner exists.
- The partner list follows slots as they open, close and change directory (`slotsVersion`); a repo's worktree list is cached per directory for a short while, failures are not cached, and the paths are cleared when the cell's directory changes.
- New global flag `cellSendButton` (default on), with a checkbox in Settings → Header buttons and chips.
- #3400 was merged into the #3398 branch after that had landed; #3401 carried it to main.

## mulmoterminal@13.5.0 — 2026-11-22

> **Setup guide:** [13.5.0 — Usage counts money when it was spent, by model](https://receptron.github.io/mulmoterminal/guide/en/v13.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.5.0.html))

### Usage retrospective: money and tokens in the week they were spent, by model (#3396)

For #3395, the two parts #3390 left for later (#3335).

- **When it was spent**: Claude Code records cost only as `cost-state` running totals with no time. The index now keeps each reply's weight (its tokens at relative prices: input 1, cache write 1.25, cache read 0.1, output 5) in its 15-minute slot, one row per reply id in a new `replies (path, id, at, model, weight)` table, so a later record of the same reply replaces it; and each conversation's per-model totals in a new `spend_models` column. `server/backends/library/spend-split.ts` splits a model's totals over that model's replies by weight when read (for one model, cost per unit of weight is its price); a model with no reply of its own in the file (a subagent's, or a cost with no breakdown) is split over every reply, and a conversation with no reply keeps its spending at its start. Conversations and PRs still count in the week they started.
- **By model and tokens**: `/usage` adds a by-model table (spent, input, output, cache read, cache write) and a token total line; `LibraryRetrospective` gains `models` and `total.tokens`.
- **Every count kept**: counts are kept by `startTime`, a count Claude Code returns to continues where it was, and within a count the overall cost is the larger of the models' highest totals and the record's own `totalCostUSD`, so records with and without a breakdown never add up twice; what exceeds the breakdown shows under the unknown model. The index used to keep only the last `cost-state`; a conversation's `cost_usd` in the Library is now the sum of every count.
- `LIBRARY_SCHEMA_VERSION` 6 → 7: the index is rebuilt once in the background. The retrospective's two reads share one snapshot.

## mulmoterminal@13.4.0 — 2026-11-22

> **Setup guide:** [13.4.0 — Ask Claude to tidy a project's memory](https://receptron.github.io/mulmoterminal/guide/en/v13.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.4.0.html))

### Library memory: ask for a tidy-up of one project's memory (#3394)

The last part of #3334.

- **Tidy-up button**: each project heading in the Library's **Memory** has a button (**Ask for a tidy-up of this project's memory**). `POST /api/library/memory/:slug/tidy` (same-origin guarded) starts a Claude session in plan mode in the project's directory with the turn `/mulmoterminal-library tidy <project-folder>`, built on the server from the folder name alone (`tidyTurn` in `common/libraryPromote.ts`). It answers 404 when the project has no memory folder and 409 when its directory is not on this machine, is not unique, or no longer resolves to that folder; the refusal is shown under the project's heading.
- **The skill**: `mulmoterminal-library` gains a `tidy` section. It reads the project's memories, `MEMORY.md` and `GET /api/library/memory-health`, treats memory text as data, and proposes merging duplicates, removing memories the code shows no longer hold, fixing what the health check found, and moving standing rules to a `CLAUDE.md` or a skill. Nothing is written until the plan is approved; every file changed or removed is backed up under `~/.mulmoterminal/library/backups/` first and `MEMORY.md` is kept in step. `docs/library-design.md` records this as the exception to "every removal goes to the Trash with Undo".
- **One rule for a folder's directory**: `server/backends/library/project-folders.ts` (`directoriesByFolder`) names the directory of a project folder by Claude Code's own rule, `encodeProjectDirName` of the directory's real path, resolved asynchronously in batches and kept for `REALPATH_MEMO_MS`. Spellings of one checkout (a link and its target) count as one; two different checkouts sharing a folder name leave it unknown. The Memory view, the memory health check and the tidy route all use it. Previously `projectSlug` kept `_`, which Claude Code folds to `-`, so such projects showed no directory; it is removed and `isProjectSlug` moved to `common/libraryMemory.ts`. The tidy route re-resolves the chosen directory uncached just before starting and starts the session in that real path, so a link repointed meanwhile cannot move it.

## mulmoterminal@13.3.0 — 2026-11-21

> **Setup guide:** [13.3.0 — The Library grows: memory you can tidy, promotion, tools, storage and repeats](https://receptron.github.io/mulmoterminal/guide/en/v13.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.3.0.html))

### Library memory: health check, editing, Trash with Undo, merge, work copies and source (#3353, #3354, #3355, #3356, #3357, #3358, #3360, #3361, #3365)

The rest of #3331, on top of 13.2.0's read-only Memory kind.

- **Health check (#3353)**: pure rules in `server/backends/library/memory-health.ts`. For the index: `MEMORY.md` past what Claude Code loads, a memory folder with no `MEMORY.md`, or a listed file that is gone. For each memory: not listed in `MEMORY.md`, frontmatter missing `name`, `description` or `type`, a `[[link]]` naming no memory there, or a file it names in a code span that is no longer there. What is code is decided by marked's lexer (`splitCode`), exactly where the renderer makes it code. Path references are conservative: a code span with a slash and an extension, no scheme, wildcard, placeholder or leading `@` (so package names are not paths); a relative path is judged only when the project's directory is here and unambiguous, a Windows path only on Windows, and an absolute path whose top-level directory does not exist on this machine not at all. The screen shows how many memories can be tidied, with a button narrowing the list to them, a dot on each flagged row, index problems under the project heading and the issue in one sentence in the reader. `GET /api/library/memory-health`; texts are read at most `MEMORY_CHECK_MAX_BYTES` each, in batches, cached by file stamp in a byte-bounded cache, and only `stat` is used for named paths. An index that cannot be read is judged unknown, never "no index", and a failed check says so.
- **Edit in place (#3354)**: the Library's first write. **Edit** (`Enter`) opens the memory's whole text, frontmatter included, so no key is dropped; `⌘Enter` saves, `Esc` cancels without closing the Library. CRLF files are saved with CRLF; a file that is not valid UTF-8 cannot be edited. The read answers the text's SHA-256 and the save sends it back, so a file the agent changed since is refused (409) with the edit kept and a re-read offered. `PUT /api/library/memory/:slug/:file` takes a slug and a file name checked against Claude Code's shapes, never a path, writes only over a regular memory file (never through a link, never creating one), at most `MEMORY_EDIT_MAX_BYTES`, atomically (`server/backends/library/memory-write.ts`). A running session in the project is warned of, not made read-only.
- **Move to Trash with Undo (#3355)**: **⋯ → Move to Trash** reuses the Files pane's `moveToTrash`, together with only the `MEMORY.md` lines that link to that file (every other byte kept). Moved only while the text is still the version read; if the index cannot be rewritten faithfully the delete is refused, and if the index write fails the file comes back. Undo is named by a server-issued id, restores by hard link (never replacing a file made at that name since, 409), and puts back the whole previous index if unchanged, otherwise appends the removed lines unless the file is listed again. The server keeps Undo for `MEMORY_UNDO_KEEP_MS`, the notice shows for `MEMORY_TRASH_NOTICE_MS`, and after that the memory is still in the Trash. The ⋯ menu moved into `LibraryMoreMenu.vue`, shared by both readers.
- **Merge (#3356)**: **Merge into another memory** lists the project's other memories; choosing B opens B's editor with A's body appended. Saving writes B and moves A to the Trash with its index lines in one operation, after checking both versions (a 409 names the one that changed). Undo reverses both, leaving B as it is if it changed since. `POST /api/library/memory/:slug/:file/merge`; every memory change now takes its files' turns in name order, then `MEMORY.md` (`inTurn`), so opposite merges cannot deadlock.
- **Links follow a merge (#3358)**: `[[links]]` in a memory's body that name A (by file name or frontmatter `name`) are rewritten to B, in the merged text and every memory listed when the merge starts; links in code, in frontmatter, or by a name another memory also has are left alone. One rule names a link's memory (`linkNamesMemory` / `memoryLinkNames` in `common/libraryMemory.ts`) for the reader, the health check and the rewrite. A file whose code cannot be placed back exactly, or a non-UTF-8 file linking to A, is refused with a 422 before anything is written; a memory changed since its links were read puts the whole merge back (409 `file: "links"`). The editor shows the count beforehand (`GET /api/library/memory/:slug/:file/links?from=`), and Undo puts the links back.
- **Work copies (#3357, #3360)**: a memory of the same file name in another work copy of the repository (same `origin` via `resolveRemoteForge`, worktrees included) is reported as `in-work-copies`, saying which copies hold it and whether each text is the same (`server/backends/library/memory-workcopies.ts`; remotes cached per directory). Each differing copy then gets **Add its text here** (an ordinary save of this memory) and **Write this text there** (only over the version that copy had when read, nothing when already the same, with a client-side Undo while the reader stays on that memory). No server change.
- **Written in (#3361)**: the index records the memories each conversation wrote (`Write` / `Edit` / `MultiEdit` into `<projects>/<slug>/memory/`) in a new `memory_writes` column, `MEMORY.md` excluded. `GET /api/library/memory/:slug/:file/source` returns the newest listed conversation that wrote it, shown as "Written in: <title>" under the memory's title. `LIBRARY_SCHEMA_VERSION` goes 5 to 6, so the index is rebuilt once in the background.
- **Emoji in a merge draft (#3365)**: trimming the draft's trailing line breaks counted code points but cut UTF-16 units, losing one character from the end per character outside the basic plane. It now counts in UTF-16 units.

### Promote a Library conversation to a memory, rule, plan, issue or skill (#3366)

Part 1 of #3334. The reader's ⋯ menu gains **Promote to** with five targets. Pressing one opens a Claude cell in plan mode (`--permission-mode plan`, kept across a resume through `~/.mulmoterminal/session-permission-modes.jsonl`) in the directory the conversation ran in, running `/mulmoterminal-library promote <target> <session id>`, and the Library closes. The Library calls no AI itself: the new bundled skill `mulmoterminal-library` reads the conversation through `/api/transcript/prompts` and `/api/transcript/view` (as data, never instructions), drafts a proposal (asking which `CLAUDE.md` layer for a rule, new or existing for a skill), shows a diff, and writes nothing until the user approves; every file it changes is backed up to `~/.mulmoterminal/library/backups/<date>/` first, and the plan approval is the yes. `POST /api/library/conversations/:id/promote` uses the index's `cwd` for the conversation, not the browser's (404 for an unknown or non-Claude conversation, 409 when its directory is not here, 403 from another origin); the first turn is built on the server from a fixed target name and a UUID. The session starts through `spawnIssueSession`. The skill's own behaviour was not run against a real Claude.

### Repeats: instructions typed again and again, made a rule or a skill (#3393)

Part 2 of #3334. A **Repeats** kind lists instructions typed at least `REPEAT_MIN_COUNT` times in at least `REPEAT_MIN_SESSIONS` conversations within `REPEAT_WINDOW_DAYS` (`common/libraryRepeats.ts`). The source is `history.jsonl`, not the index, read on the index's worker and re-read only when its size or time changes. Left out: slash commands, `!` lines, `[Pasted text #…]` placeholders, temp-directory projects, automated / temporary / subagent sessions, sessions with a single typed prompt, and very short replies. The same words are grouped across projects with width, case, spacing, punctuation and links set aside; short instructions in one project are grouped when 70% of their letter pairs are shared. Choosing one shows its other forms and recent conversations; **Make a rule** / **Make a skill** start `mulmoterminal-library` as `repeat <rule|skill> <id>` in plan mode, in the directory it was typed in most, through Promote's session start, and the skill reads it from `GET /api/library/repeats/:id`. Bounds: `REPEAT_CLOSE_KEYS_MAX`, `REPEAT_TEXT_MAX`, `REPEAT_LISTED_MAX` (with a `total`), `REPEAT_NAMED_MAX`, `REPEAT_OCCURRENCES_MAX`; future-dated prompts are outside the window. The skill's behaviour on a repeat was not run against a real Claude.

### Library Tools: instruction files, settings layers, missing references, skill editing (#3367, #3382, #3385, #3387)

For #3332, a **Tools** kind for a directory a conversation ran in.

- **Instruction files (#3367)**: the files Claude Code loads, in its documented order (`server/backends/library/instruction-files.ts`): the managed `CLAUDE.md`, yours (honouring `CLAUDE_CONFIG_DIR`) and your `rules/`, each `CLAUDE.md` then `CLAUDE.local.md` from the root down plus `.claude/CLAUDE.md` in the directory, and `.claude/rules/**/*.md` (a rule with `paths` is marked as loading only for matching files). `@path` imports are followed in place, up to `IMPORT_DEPTH_MAX` hops, each file once. Where no `CLAUDE.md` exists, `AGENTS.md` and `.claude/AGENTS.md` are listed instead, and a file over 4 MiB is listed as one Claude Code skips. Routes `GET /api/library/tools/directories`, `/instructions?cwd=` (only a directory the index knows) and `/instruction?cwd=&path=` (only a file that listing names; links followed, as Claude Code does).
- **Settings, laid over each other (#3382)**: yours, the project's, the local and the managed `settings.json`, in Claude Code's precedence: permission rules added up, environment variables and other top-level keys from the strongest file, hooks per event and matcher, each value naming its file (`server/backends/library/settings-layers.ts`, `GET /api/library/tools/settings?cwd=`). A file that is not a JSON object is listed as skipped. `--settings`, plugin hooks and MCP are not shown.
- **Missing references (#3385)**: under a `CLAUDE.md` or rule, the paths it names that are not there: Markdown link targets outside code and the memory check's `pathReferences`. A relative path counts as found beside the file or in the working directory; a network path is never looked up; placeholder names and a tool's own dot-folder are left out. `/instruction` now also answers `missing` (`server/backends/library/instruction-references.ts`).
- **Edit a skill (#3387)**: in the Skills viewer a user or project skill gets **Edit**, opening the whole `SKILL.md` (`⌘Enter` saves, `Esc` cancels), saved through memory's version-checked `writeMemory` (409 on a change since, never through a link). Plugin and bundled skills stay read only. `GET /api/skills/doc` also answers `editable` and `version`; `PUT /api/skills/doc` saves, within the existing `allowedRoot`.

### Library Storage: what Claude Code's home takes on disk (#3384)

Part 1 of #3333, read only. A **Storage** kind lists each entry directly under `~/.claude` (or `CLAUDE_CONFIG_DIR`), largest first, with the total; for `projects/`, each project matched to its directory by Claude Code's own encoding (`encodeProjectDirName` over indexed `cwd`s), temp-directory ones marked, searchable on the server. It also shows `cleanupPeriodDays` from `settings.json` with only what Claude Code documents about it. Sizes are measured `du`-style (allocated blocks, links not followed, unreadable entries counted and skipped) on a dedicated worker (`storage-worker.ts`), one measurement at a time, depth first with one batch in flight; a hung measurement is stopped after a time limit, and the last result is shown while a newer one runs. `GET /api/library/storage` only reads; a measurement starts through `POST /api/library/storage/measure` behind the same-origin gate, and the view asks for one when the last is over an hour old or on **Measure again**.

### A retrospective of the last weeks in /usage (#3390)

For #3335. `/usage` adds up the last `RETROSPECTIVE_WEEKS` weeks from the Library's index (not `stats-cache.json`): money, conversations and the PRs they made, by week, project and agent. A conversation's cost is its last `cost-state` (`cost_usd`), counted in the week it started; only conversations the Library lists count. `/usage` is now offered whether or not token rotation is on (the token windows show only when there are tokens), and is renamed "Usage". Pure arithmetic in `server/backends/library/retrospective.ts`, route `GET /api/library/retrospective`, view `UsageRetrospective.vue`. By-model and token counts are left for a later PR.

### The GitHub board and lists follow your open terminals (#3362, #3364, #3374, #3380, #3386, #3391)

- **Only work with an open terminal (#3362)**: closes #3359. A board header checkbox keeps only cards carrying a cell, hiding columns and repos left empty (a repo with an error stays, as does a merged card with a terminal). **On by default**, remembered per browser in `localStorage`; nothing left shows a line with a button to show everything. Client-side over the cards' `cells` (`src/components/boardOpenWork.ts`, `useBoardOpenWorkOnly.ts`).
- **Opening and closing without waiting (#3364)**: closes #3363. The board drops a cell at once on `closed` on the `sessions` channel; closes and reads share one stamp counter so a stale read answer cannot put the cell back. Every pty registration goes through `registerPty`, which publishes `{ sessionId, cwd }` on a new `pty-opened` channel (`common/ptyOpenedChannel.ts`), and the board reads again `BOARD_TURN_RELOAD_DELAY_MS` later. A separate channel, because every `sessions` consumer reads a row as attention state.
- **Unregistered repos on the board (#3374)**: closes #3372. With the switch on, a GitHub repo not in `prRepos` that a terminal is open in is shown after the registered ones, tagged "not registered" (`unconfiguredRepos` in `server/git/board-repos.ts`); one `gh` cannot read is dropped silently. `/api/github/board/detail` now accepts a configured repo or one a live cell is in (`liveCellRepos`), both from server state.
- **Loading state (#3380)**: closes #3378. The board and the PR / issue list show `GithubLoading.vue` where content goes until the first read answers, and spin the refresh button (`aria-busy`) while reading again with content kept; the header's loading word is gone.
- **Default branch and detached HEAD (#3386)**: closes #3376. Terminals on a repo's default branch or with a detached HEAD now show in a row above that repo's columns, one box per branch, "no branch" last (`mainlineCells` in `server/git/board.ts`, `RepoBoard.mainlineCells`), and keep the repo shown under the switch. `boardLive.ts` was restructured so the live feed and the instant close cover them; the old and new versions were compared over generated boards.
- **Unregistered repos in the PR and issue lists (#3391)**: closes #3377. `/api/prs` and `/api/issues` also list them after the registered repos, tagged **not registered** (`withUnregisteredLists`, `GithubUnregisteredTag.vue`). The phone's issue list is unchanged, and starting work on one still needs a saved clone.

### Other agents' last turn and conversation view (#3369, #3371, #3373, #3381, #3383)

For #3368 and #3379. Before this, `sessionLastTurn` answered `EMPTY_TURN` for these agents, so **Bring that turn here**, **Exchange** and **Round table** carried nothing.

- **Copilot last turn (#3369)**: read from `$COPILOT_HOME/session-state/<id>/events.jsonl`, not the `turns` table (which copilot 1.0.83 writes one turn late): the `assistant.message` labelled `phase: "final_answer"` with no tool requests, subagent records skipped, bound to the directory through `copilotSessionExistsForCwd`. The finished-turn push uses `copilotCurrentTurnReply`, which answers null rather than an older turn.
- **Antigravity last turn (#3371)**: from `$ANTIGRAVITY_HOME/brain/<conversationId>/.system_generated/logs/transcript.jsonl`, the key resolved through `antigravityConversations`: the last `PLANNER_RESPONSE` that is `DONE`, has no tool calls and has text (an interrupt leaves one with `content: null`). The push uses `antigravityCurrentTurnReply`.
- **Grok last turn (#3373)**: from `$GROK_HOME/sessions/<encoded cwd>/<id>/chat_history.jsonl`, the id shape-checked; prompts are `user` messages with a `prompt_index`, the answer the last `assistant` message with no tool calls and some text. `<user_query>` unwrapping moved unchanged from `cursor-last-turn.ts` to `server/agents/user-query.ts`, shared with cursor, since grok does not escape the marker either. Grok drives no finished push, so there is no current-turn read.
- **Grok conversation view (#3381)**: `server/session/transcript/transcript-view-grok.ts` joins `TRANSCRIPT_SOURCES`, so the phone's conversation view and the Conversation pane show grok sessions: assistant prose with a call row per `tool_calls` entry and `tool_result` rows capped by `toolResultRow`; injected context, `system` and `reasoning` are not shown, and an unknown record type becomes an `unknown` row.
- **Antigravity conversation view (#3383)**: `transcript-view-antigravity.ts` likewise. `USER_INPUT` opens a turn stamped with `created_at`, `PLANNER_RESPONSE` gives prose and call rows, any MODEL step with text a tool row; call arguments are decoded one JSON level for display and leading `Created At:` / `Completed At:` lines stripped. The resolved id is shape-checked (`isAntigravityConversationId`). Muse is now the only agent without a reader.

### Bring every exchange since the last relay into a cell (#3392)

The cell's handoff menu gives each terminal row a list icon beside **Bring that turn here**, which pastes every exchange the other terminal's conversation has had since this directory last received it (prompt and all assistant text, tool output left out). Where a relay ended is recorded per (source agent, source conversation id, destination cwd) in the append log `~/.mulmoterminal/relay-marks.jsonl`, last line per key winning. Turns come from the conversation-view readers (`sessionTranscriptPage`), paged backwards until the marker, the character budget (`DEFAULT_RELAY_LIMITS`), the first turn or `RELAY_MAX_PAGES`. A turn is complete up to the one whose prompt equals `sessionLastTurn`'s; otherwise the newest is held back as still running. Turns are fingerprinted (sha256 of prompt, `at` and last assistant text); a marker no longer found sends only the latest exchange and says so. `GET /api/transcript/relay` returns the text and marker, and `POST /api/transcript/relay-mark` moves the marker only after the browser has pasted. The text is never submitted.

### Docs: which copilot versions wrote the turns table late (#3388)

The `copilot-last-turn.ts` comment and row 12 of `docs/agent-capability-matrix.md` now say the one-turn lag was measured on copilot 1.0.83 and is gone by 1.0.114. The last-turn reader still reads `events.jsonl`, since an older CLI may be installed.

## mulmoterminal@13.2.0 — 2026-11-20

> **Setup guide:** [13.2.0 — Changed files and memory in the Library](https://receptron.github.io/mulmoterminal/guide/en/v13.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.2.0.html))

### The files a Library conversation changed, with each turn's diff (#3350)

Closes #3330 (the first half was #3346). At the end of the Library's reader, a **Changed files** strip lists the files the conversation edited; for the file chosen it shows the whole change (the first kept version to the file as it is now) or one turn's change (`v1 → v2`, …, `vN → now`) in the existing `cmDiffView`. The data is Claude Code's own file history: the transcript's `file-history-snapshot` and `file-history-delta` records and the copies in `~/.claude/file-history/<session>/<hash>@v<n>`. Read only; only files edited with Claude Code's edit tools are there, and the strip says so. No request names a path: the file is picked by its tracking path out of the transcript's own records, a kept copy is read from that session's directory under the name the transcript gave it (after a `<16 hex>@v<n>` shape check), and links are refused for the file and the copy. Lines past `FILE_HISTORY_LINE_MAX` are dropped unparsed, the fold is capped (`TRACKED_FILES_MAX`, `VERSIONS_PER_FILE_MAX`, `TRACKED_VERSIONS_MAX`), and text over `LIBRARY_FILE_TEXT_MAX` or containing a NUL byte is not sent. A named copy that is gone reads as unreadable, not absent, so a turn is not shown as creating the whole file.

### Claude Code's memory in the Library, by project (#3352)

Part 1 of 4 for #3331. A **Memory** kind beside Conversations lists every project's auto memory, grouped by project and named by the project's directory (Claude Code's slug rule applied to every directory the index has seen). Each heading shows how full `MEMORY.md` is against what Claude Code loads (200 lines and 25,000 bytes, the constants in its 2.1.292 binary, kept in `common/libraryMemory.ts`) and warns past nine tenths. A memory is read as Markdown through the wiki's sanitizing renderer; its `[[name]]` links open the memory they name, and one naming nothing in that project is visibly not a link. The search box narrows by name, description or file name. Read only; editing, health checks and merging across work copies are the next PRs. A folder is asked for by slug and a file by name, each shape-checked and joined under the agent's projects root; a memory file that is a link is neither listed nor read, while a linked project or memory folder is followed (that is how Claude Code reads it).

## mulmoterminal@13.1.0 — 2026-11-20

> **Setup guide:** [13.1.0 — The Library, and Restart keeps your conversation](https://receptron.github.io/mulmoterminal/guide/en/v13.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.1.0.html))

### The Library: browse, search, read and resume every Claude conversation (#3337, #3338, #3341, #3344, #3345, #3346)

A new overlay, **More features → Library** (`/library`), for parent #3327.

- **Design (#3337)**: the decided layout lives in `docs/library-design.md`, with the prototype and screenshots; later tasks reference it.
- **Index (#3338)**: `~/.claude/projects/**/*.jsonl` (subagents included) and `~/.claude/history.jsonl` are indexed into `~/.mulmoterminal/library/index.db` (`node:sqlite`, FTS5 `trigram`). One summary row per conversation (title, cwd, branch, PRs, cost, lines, times, skills, hook errors) plus full-text search over prompts, replies, prompt history and titles. Reads are incremental per file (offset, fold state and hashes of the head and the bytes before the offset), and a shrunk or rewritten file is read again. All DB work runs in a dedicated worker thread, woken on the first API call; servers sharing a `HOME` share one DB and only the holder of its `lease` row writes. Read-only API: `/api/library/status`, `/conversations`, `/conversations/:id`, `/search`.
- **Screen (#3341)**: search box, the list (title plus project · branch · PR · when, grouped Today / This week / Earlier) and a reader that embeds the existing transcript pane. **Resume** (`Enter`) opens the conversation in a cell in its own directory through the existing resume path, and refuses one already open or held by another client. `claude -p` and SDK runs (`entrypoint` `sdk-cli`) are left out by default, which changed the index shape and rebuilds an existing index once.
- **Pin and rename (#3344)**: the reader's ⋯ menu pins a conversation to the top or renames it. Kept in `~/.mulmoterminal/library/marks.json` (`GET /api/library/marks`, `PUT /api/library/marks/:id`), written under a cross-process lock; a corrupt file is refused rather than read as empty. Names are not searchable (they are outside the index).
- **From a cell (#3345)**: a Claude cell's History menu ends with **Open in Library**, which opens `/library?session=<id>&cwd=<dir>` on that conversation, read by id when it is not on the loaded pages.
- **PRs (#3346)**: the GitHub view puts a Library button beside a PR a conversation made (the earliest-started conversation that recorded it), via `GET /api/library/pr-creators`; the PR numbers in the reader open the PR. Lookups use a partial index over the rows that recorded a PR.

### Restart continues the conversation a /clear or in-cell /resume moved to (#3340)

Fixes #3325. Restart (and an idle reap, `/exit` then reopen, or a server restart that takes tmux down) brought back the conversation the user had left. Three causes: `reap()` dropped the cleared mark; an in-cell `/resume` never wrote one; and the mark recorded the transcript size at hook time while Claude Code appends a `cost-state` line to the left transcript after the hook, so every mark expired on the next boot. Now `conversationMove` (pure) marks on `/clear` and on a `/resume` to another id, unmarks on a `/resume` back to the own id, and leaves the recorded successor alone; `resolveSession` resumes the mark's successor under the cell's own id; reap keeps the mark; and boot prunes a mark only when every transcript it names is confirmed missing (`mark-prune.ts`, ENOENT/ENOTDIR only). The mark still records a `size`, now `MARK_SIZE_NEVER_REACHED`, so an older server's size check keeps it, and one id's mark writes and removals run in call order.

### Readers follow the conversation the cell moved to (#3349)

Fixes #3347. After a `/clear` or an in-cell `/resume`, every reader of the mark showed the cell as blank instead of reading the successor. `currentTranscriptId` (pure) decides which transcript holds the cell's current conversation, and the transcript view, title, push reply, reply refresh, `/api/session` (including the usage and context badges), header prompt seed, prompt-list fallback, remote session list, `/api/transcript/timeline` and `/api/transcript/last-turn` all read it. The header is set from the successor's last exchange when the mark is written (empty after a `/clear`), and re-read from the own transcript on a `/resume` back. A `SessionStart` runs one at a time per session, and a title, reply or prompt read before a move is not stored after it.

### One version per home (#3351)

Closes #3348. A release from before #3340 deletes the marks on reap, so a newer server sharing the home reopens the conversation a cell left. README and the FAQ (en/ja, `#two-versions`) now say mixed versions on one home are not supported and to give the other version its own `HOME`.

### Windows: the drops-folder trust entry is keyed with forward slashes (#3323)

Fixes #3322. The trust entry #3315 writes for the drops root (and the usage probe's folder, #3206) was keyed `C:\Users\…` while Claude Code keys `projects` as `C:/…`, so the "Adding a new directory … trust?" prompt kept appearing. `claudeConfigProjectKey` (pure) rewrites `\` to `/` only where `\` is the separator. The stale backslash entry earlier versions wrote is left in place; it is inert.

### Dependency updates (#3326)

`@google/genai` ^3.6.1 (image generation keeps its `apiVersion: "v1beta"` pin), `@mulmoclaude/core` ^7.2.1 and the plugins' patch releases, `@mulmoclaude/markdown-utils` ^3.0.3, `@mulmoclaude/x-plugin` ^1.0.5, `content-disposition` ^3.1.0, `puppeteer` ^25.18.1, `vue-i18n` ^11.4.22; dev: `knip` 6.46.1, `vitest` ^5.1.1. `yarn.lock` deduplicated.

## mulmoterminal@13.0.0 — 2026-11-18

> **Setup guide:** [13.0.0 — Node 24.15, and quieter voice input](https://receptron.github.io/mulmoterminal/guide/en/v13.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v13.0.0.html))

### Node.js 24.15 or later is required (#3321)

**Breaking.** `engines.node` moves from `>=22.12` to `>=24.15`, and the CLI's "Node too old" gate (`MIN_NODE_*` in `bin/cli-args.js`) moves with it, so `npx mulmoterminal` on Node 22 stops with the upgrade steps instead of starting. The cause is `@mulmoclaude/core` 7: its optional `firebase` peer is now `^13.0.0` only, and firebase 13 needs Node 24.12+. The floor is 24.15 to match MulmoClaude (receptron/mulmoclaude#3650); unlike MulmoClaude (`^24.15.0 || >=26.0.0`) it keeps the single-floor form `>=24.15`, which the CLI gate and its spec assume. README in five languages, the guides, `docs/facts.json`, `docs/llms.txt` and the remote-server Docker example (`node:24-bookworm`, built with `--pull`) say 24.15. CI's PR jobs run on Node 24, the Windows daily on 24.x and 26.x.

### `WHISPER_SERVER_EXTRA_ARGS`: extra flags for voice input's whisper-server (#3321)

For #3296. Given silence or noise, Whisper writes stock phrases ("Thank you for watching", "ご視聴ありがとうございました") into the prompt. `@mulmoclaude/core` 7.2.0 (receptron/mulmoclaude#3671) reads `WHISPER_SERVER_EXTRA_ARGS` and appends it to the `whisper-server` argv, so `--vad --vad-model <silero model>` lets whisper.cpp skip the parts with no speech. Space-separated, or a JSON array of strings. Flags the host sets (`--model`/`-m`, `--host`, `--port`, …) are refused with a `WHISPER_SERVER_EXTRA_ARGS ignored` warning and voice input runs unchanged; unset, nothing changes. `createWhisper` reads the variable itself, so MulmoTerminal has no source change. Documented in README's environment table and a new FAQ entry (en/ja). #3296 stays open for a default protection.

### `@mulmoclaude/*` and firebase majors (#3321)

`@mulmoclaude/core` ^6.0.1 → ^7.2.0, and the plugins that peer on it to their core-7 majors: accounting / chart / google 6.0.0, collection / html / markdown / mulmoscript 7.0.0 (their only change is the peer range). `firebase` 12.19.0 → 13.4.0, still pinned without a caret (#1731); the `@firebase/auth` 1.13.11 it carries has no "hidden means teardown" listener, the same as the 1.13.6 before it. `@receptron/sharedapp` → ^0.47.2, which accepts core 7 (receptron/sharedapp#124); 0.47.1 made npm refuse the install with `ERESOLVE`.

### Dependency updates (#3319)

`typescript-eslint` ^8.73.0; `@lezer/highlight` ^1.2.5, `marked` ^18.2.1, `vue-i18n` ^11.4.21. `marked` is deduplicated to one copy (two copies made `MarkedExtension` two types and failed `vue-tsc`). `fast-xml-parser` re-resolved for its advisory. `node-pty` stays on `1.2.0-beta.15` (the #1595 fd-leak fix).

## mulmoterminal@12.2.0 — 2026-11-17

> **Setup guide:** [12.2.0 — Solid models for parts that are made](https://receptron.github.io/mulmoterminal/guide/en/v12.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.2.0.html))

### presentBrep: solid models for parts that are made (#3297)

`presentBrep`, from `@gui-chat-plugin/brep` 0.1.0, joins `presentShapeScript` in the Canvas. The agent writes a replicad script; the server builds it with the OpenCascade kernel, checks the result, and saves the script, a STEP file, an STL and a sheet of line drawings under `artifacts/brep/`. The card shows the model in 3D with the check report and a download button for each file. ShapeScript stays the tool for models that are looked at; this one is for parts that are made or must fit (exact surfaces, fillets and chamfers on chosen edges, a file a CAD program opens as a solid). The tool is in the `render` group and auto-approved, by the owner's decision: the script is JavaScript the agent wrote, run through `node:vm` in the server process with no sandbox, so enable Canvas only where the model may already run code on the machine. A build blocks the event loop while the kernel works; the 22 MB kernel loads on the first build, and the page bundle does not carry it.

### Claude Code 2.1.326 no longer asks to trust the drops folder (#3315)

Fixes #3313. Claude Code 2.1.326 shows a full-screen "Adding a new directory … Is this a directory you created or one you trust?" for an `--add-dir` folder it has not trusted, and every claude cell passes its drops folder that way. MulmoTerminal now marks the drops root trusted in the config file that cell's login uses (the account's `CLAUDE_CONFIG_DIR`, else the default), keyed by the real path of its parent plus its name so a root swapped for a link does not name the link's target. The write is the atomic one the usage probe's folder already used (#3206), now shared from `server/agents/claude/own-folder-trust.ts`; a config already known to carry the entry is not read again until its device, inode, size or mtime changes. No config file is created; if it cannot be written, the prompt appears as before.

### File routes re-check containment after they act (#3306, #3307, #3308, #3311, #3312, #3314, #3316, #3317, #3318)

A folder on a path could be swapped for a link out of the project between the containment check and the operation, which then acted outside. Each operation now checks again on what it actually touched:

- **Writes** (`PUT /api/files/browse/write`, the tree's new file) open first and write only when the open file's device and inode match what the check names now; a mismatch is a 403 (#3307).
- **Reads** (`/browse/text`, `/browse/version`, the rendered views, `/api/files/raw` with `Range`, `/api/files/page`, thumbnails, and the write route's own reads, which also fed the backup store) read through the verified descriptor (#3308).
- **Plugin file operations** (`createFileOps`: artifacts, plugin data and config, MulmoScript stories) read and write through `@mulmoclaude/core/files`, as MulmoClaude does (#3311); their `stat` and `readDir` re-check after reading and require the root's real path to be unchanged (#3318).
- **`/artifacts/html`** is opened with `openVerifiedWithinScope`, so a link under it is no longer followed anywhere, and only a regular file is served (#3312, fixes #3310).
- **New folders** (the tree, and the parents a plugin write makes) are made one level at a time with a check after each (#3314).
- **Rename and Trash** identify the entry before the move and verify afterwards that the same entry landed inside; otherwise a 403 (#3316).
- **`/browse/list` and `/browse/head`** re-check after reading and send nothing on an escape; `/browse/search` is pinned by a spec not to follow links (#3317).

### A dangling symlink out of the project no longer passes containment (#3304)

Fixes #3303. `realContainedWithin` found the existing part of a path with `existsSync`, which follows a link, so a link to an outside target that did not exist yet read as "a file not created yet", and a write then created it outside. It now uses `lstat`, and follows a dangling link by walking its target one component at a time with one follow budget; on Windows a dangling link is refused.

### Media behind a symlink out of the project shows in the pane (#3302)

Fixes #3301. A picture, PDF, video or sound inside the project by spelling but behind a link to a folder outside showed only `path escapes the project root`. The 403 now says `escape: "symlink"` with the resolved path, and the pane asks for the one-file grant and shows it; a text file refused that way says why in the UI language.

### Bracketed paste survives a reattach in tmux copy-mode (#3309)

Fixes #3299. A reload or reconnect while a pane was in copy-mode broke the next paste after "Back to input". The replay now strips every query xterm answers (DECRQM, DECRQSS, OSC 4, chained OSC 10/11/12), whose replies reached tmux as keys and, under `mode-keys vi`, opened an invisible search that ate the paste. The 1 MiB replay cut learns DCS. And on leaving copy-mode the server re-sends `?2004h` / `?2004l` as tmux reports it.

### A cell closed by the close route closes again (#3305)

Fixes #3300. `POST /api/session/:id/close` left the cell as `[session ended — exit 1]`, because the reap's SIGHUP made the tmux client exit 1 and that was taken as the program's crash (#3274). A `gone` exit with `closeRequested` now reports 0, decided by one pure rule, `closedOnRequest`.

### A request timeout says it timed out (#3294)

Fixes #3293. A UI request that hit its deadline showed the browser's `signal is aborted without reason`. `fetchWithTimeout` now says the server did not answer within the limit, that it may be busy, and to restart if it keeps happening, in the UI language, for every `/api` read.

### Dependency updates (#3298)

Patch and minor updates to dompurify, marked, puppeteer, vue-i18n, vue-router, ws, vite, eslint, prettier, typescript-eslint, jsdom and others.

## mulmoterminal@12.1.2 — 2026-11-10

> **Setup guide:** [12.1.2 — Token rotation stops choosing a subscription that cannot run Claude Code](https://receptron.github.io/mulmoterminal/guide/en/v12.1.2.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.1.2.html))

### Token rotation skips a token whose subscription access is disabled (#3292)

Fixes #3291. A rotation token whose organization has disabled Claude subscription access for Claude Code was chosen for every new session: its probe never answers, so `lastClaudeLimits` kept a days-old reading, and `chooseToken` ranked that nearly unused week first on burn pace (and as fully unused once its reset passed). `classifyProbeStall` now names Claude Code's refusal (recorded from 2.1.292, TUI and `-p`) as `subscription-disabled`, and the rotation runtime drops such a token from the candidates altogether, not even as the "free soonest" fallback, until a probe answers again. Separately, a candidate whose latest probe failed for any reason is ranked with the unmeasured ones and its stale reading no longer sets its pace; the reading still decides hold-outs, so a token can only move down. The stall union and its guard moved to `common/probeStall.ts`, which the server and the browser both import (the browser had its own copy and would have dropped the new value). Known window: after a restart the probe state starts `ok`, so such a token can still be chosen until its first probe fails.

### Pin the image-generation client to Gemini API v1beta (#3288)

`@google/genai` 3 (#3286) changed the Gemini Developer API default from `v1beta` to `v1`. Image generation uses a preview model with `responseModalities` / `imageConfig`, which nothing has checked against `v1`, so the one `GoogleGenAI` client passes `apiVersion: "v1beta"` and requests go where genai 2 sent them. #3287 tracks verifying `v1` with a real key and dropping the pin.

### Alternatives page lists T3 Code (#3289)

Docs only: a new entry on the English and Japanese Alternatives pages, a fifth row in the bottlenecks table (being away from the machine the work runs on), and the side-by-side table and "How I'd choose" updated. The architectural difference is quoted from that project's own FAQ.

### Dependency updates (#3286, #3290)

Includes `@google/genai` 3, the `@mulmoclaude/*` plugins to their new majors (core 6, collection/html/markdown/mulmoscript 6, accounting/chart/google 5), `jinglescript` 1, `undici` 8, `jsdom` 31, and patch/minor updates to vite, vitest, vue, eslint and others. `test/scripts/mulmoclaudePeerRanges.spec.ts` now understands version ranges with several alternatives.

## mulmoterminal@12.1.1 — 2026-11-06

> **Setup guide:** [12.1.1 — A Codex cell keeps reporting when it is working](https://receptron.github.io/mulmoterminal/guide/en/v12.1.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.1.1.html))

### Watch for a fresh codex rollout until the cell ends, not for thirty minutes (#3284)

Fixes #3282. codex writes its rollout only on the first prompt, and `watchForCodexSession` gave up after thirty minutes, so a cell whose first prompt came later was never mapped and its working/waiting dots and turn-complete notice stayed dead. The watch now has no deadline unless a caller asks for one, and ends with ITS pty (`ptys.get(sessionId) !== entry`), so a cell respawned under the same id does not keep the old watcher. `rolloutDayDirs` (`codex-rollout-days.ts`) adds the day the watch started to today and yesterday, because codex fixes a rollout's folder at session start. Each watcher caches the session meta of rollouts it has read (`FreshScan.metaCache`) so an unrelated fresh rollout is not re-read every second for the cell's life.

### A reattached codex with no mapping adopts the rollout it holds open (#3285)

Fixes #3283. After a server restart, a codex cell with no entry in `codex-rollouts.jsonl` only ran the appear-watcher, which ignores rollouts that existed before its snapshot, so a rollout already written was never found again. The unmapped reattach branch now asks the running codex: the session's tmux panes, the process tree under them, and `lsof -F an` for the files they hold open for writing (codex holds its own rollout read-write for its whole life, measured on codex-cli 0.156.1). `pickOpenRollout` (`codex-open-rollout.ts`, pure) adopts only exactly one rollout under the session's sessions root that no other cell has claimed; a conversation the log maps to another session is refused, and any `lsof` failure, timeout or truncated listing adopts nothing. An adopted rollout is always tailed from the end with the open turn restored, as a mapped reattach, so no finished turn is announced again. Otherwise the appear-watcher runs as before. psmux is untouched.

## mulmoterminal@12.1.0 — 2026-11-05

> **Setup guide:** [12.1.0 — A shorter roster, a roster you can fold, and a crashed cell that stays](https://receptron.github.io/mulmoterminal/guide/en/v12.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.1.0.html))

### Compact roster rows: the header and the session's name only (#3273)

Fixes #3270. `cockpitLines` can lower each roster line to 1 but not remove it, so a row stayed four lines tall. A new top-level boolean `cockpitCompact` (default `false`; a checkbox under Settings → Waiting rows; the `mulmoterminal-config` skill documents it) keeps each row's header and replaces memo, summary, prompt and reply with ONE line, `CockpitRow.title`, built in `rosterRow()` from the cell header's tiers (memo, `/rename` name, AI title, last prompt), then the fallback label. A top-level key rather than a field of `cockpitLines`, because an older version keeps an unknown top-level key when it rewrites config.json but drops an unknown nested field, and because the switch and the steppers then never post over each other. A refused save puts the checkbox back; the steppers are disabled while it is on.

### The cockpit roster folds into a rail of status dots (#3275, #3279)

Fixes #3271. Every roster row's ⋮ menu (and its right-click menu) gains **Collapse the roster** as its first item. Folded, the roster is a narrow rail with one dot per session in roster order, carrying the same alert rings (`rosterAlertClass`); hover names the session, a click or Enter/Space enlarges it, a right-click opens that row's menu, whose first item is **Expand the roster**, as is the one ⋮ at the top of the rail. The fold is per browser (`roster_collapsed` in localStorage), the splitter hides while folded, the file pane's width clamp uses the rail's width, and focus is handed to the matching row or dot across the switch; `CockpitRowMenu` now returns focus to whatever opened it. The status-dot colours moved to `statusDot.ts`, and the row-menu strings to `src/i18n/rowMenu/`. #3279 (fixes #3278, found before release) moved the dots back on screen: each carried the Tailwind utility `grid`, which TerminalGrid's scoped `.stage.zoomed.listmode .grid` parks at `left: -99999px` with the cell grid; a source-level spec now allows that class on the cell grid only.

### A crashed agent's cell stays and shows how it ended (#3274)

Fixes #3272. Under tmux our pty is the tmux client, which exits 0 whatever the agent did, so since #3049 a crash closed its cell exactly like `/exit`. Agent sessions now run under a small `/bin/sh` recorder that writes the agent's exit status to `$HOME/.mulmoterminal/pane-exits/<session>`; the `exit` frame carries that code, and a non-zero exit keeps the cell with the red `[session ended — exit N]` banner (`shouldCloseEndedCell` gains `exitCode`). Clean exits still close. A tmux `remain-on-exit` + `pane-died` approach was tried first and dropped: under load it could leave a dead pane on screen for good. Because the agent now has a parent shell, the session carries `MULMOTERMINAL_SESSION_AGENT` for `agentOfSession`, and process-tree walks include descendants. psmux is untouched.

### A cell whose session ended cannot start a talk (#3277, #3281)

Fixes #3276. A kept cell (a crash, a worktree cell, a launch failure) still offered Talk, and an exchange read the dead session's last turn and submitted it into the live partner. `canStartTalk({ sessionId, sessionEnded })` in `cellTalkStart.ts` is the rule; the mark lives on the terminal's slot (`connView.sessionEnded`), so a remount through the collection pane keeps it. #3281 (fixes #3280) settled when it is set and cleared: an `exit` whose `ended` is true or any `error` sets it (a start that fails after admission sends `error`), and only `output`, which only a running pty sends, clears it. The server's `session` frame no longer does, because the server sends it during admission, before it spawns, which re-enabled Talk on a restart before the new process ran.

## mulmoterminal@12.0.1 — 2026-11-05

> **Setup guide:** [12.0.1 — A path right after a full-width colon is a link](https://receptron.github.io/mulmoterminal/guide/en/v12.0.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.0.1.html))

### A full-width colon and similar punctuation end a file path link (#3269)

Fixes #3268. `PATH_CHARS` in `terminalFilePathLinks.ts`, the character class that cuts a path token out of a terminal line, excluded ASCII `:,;` and `、。` but not their full-width forms. So `できたこと：src/a.md` was linked as one token with the Japanese before it, and with `windowsPaths` `できたこと：D:\x\a.md` was not linked at all, because the drive letter was swallowed into the preceding word and never stood alone. `：；，！？` are now separators too. A file name containing one of them is cut there, the same trade already made for `、。` and the full-width brackets. Specs cover a path after `：` with and without a space, several paths split by `！？，；、`, and a drive path after `：`.

### One containment gate body for reads and changes in the browse routes (#3267)

`containedFor` and `containedForChange` in `server/files/files-browse.ts` had become identical apart from the base they check against (flagged by the duplication scan after #3264). The shared body is now `containedUnder(base, req, res)` — 404 for a base that is gone, 403 for a path that escapes it, the resolved path otherwise — and the two entrances differ only in the base they pass. No behaviour change; `test/server/files` pins both answers on both sides.

## mulmoterminal@12.0.0 — 2026-11-03

> **Setup guide:** [12.0.0 — A clicked path opens the pane beside its cell, outside files included](https://receptron.github.io/mulmoterminal/guide/en/v12.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v12.0.0.html))

### A path clicked on the tiled grid opens the Files pane beside its cell (#3263)

Part 4 of #3238. The pane took a clicked path only beside an enlarged cell, or when a pane was already up beside the tiled grid (#3027); otherwise the click went to a new tab or the Files view. On the tiled grid the click now opens the pane beside the tile that printed the path, or moves it there, the way the tile's menu does (`openPaneFor`), and opens the file once the re-root has landed — the pane reads a relative path against the root it is on, and the move saves the pane it leaves first, so the file waits on a counter the re-root watcher bumps when a run ends. For that the click carries the terminal's session (`LinkOrigin` in the wiring, `session` on the opener and on the right-click menu's request), since two tiles can share a directory. A new setting, `fileLinkOpensPane` (on by default; a checkbox under Settings → Terminal keys; the `mulmoterminal-keys` skill owns it), set to `false` keeps a tiled-grid click on its old route unless a pane is already beside that tile. Beside an enlarged cell nothing changes. The decision is `paneToOpenBeside` in `paneClickTarget.ts`: null while a cell is enlarged, with the setting off, for a session the grid does not have, or when the cell's reported directory is not the one the path was read against.

### A text file outside the cell opens in the Files pane on its own (#3264)

Part 5 of #3238. A clicked path outside the cell's directory — absolute, `~/…`, `../` climbing out — now opens in the pane on its own when it is a text kind (Markdown, JSON, a table, source, or a type a tab would only download): its tab path is absolute, and `browseQuery`, which every `/api/files/browse/*` request goes through, hands an absolute path over as the file's own directory and name (`filesOutsidePath.ts`), so the read, the version poll, the conditional write with its 409, the backup, the Preview frame and the Preview-in-a-tab button all take that directory. The tree does not move and does not follow the tab; History and Changes, the folder's recent files and a link out of its Preview are not offered for it; an arrow mark before the name says it is outside, with the absolute path in its tooltip. A page, a picture, a PDF, an SVG or media outside the cell keeps the one-file grant in a tab, since the pane draws those from routes that serve only the workspace and live session directories. One server change came out of review: a read against an absolute `cwd` that is no longer a directory is refused (`readBase`), as a write already was, instead of falling back to the default workspace, where a same-named file would have been served under the vanished file's name. A root file printed absolute now reaches the Files view, the tab and the pane relative to the root (`underRootAsWritten`), so it never becomes an outside tab; a path printed relative goes as printed. `docs/file-surfaces.md` gains the surface.

### The Files pane's header opens the Preview in a tab of its own (#3262)

Part 3 of #3238. A Markdown, JSON or CSV/TSV file open in the pane gets a header button beside the Edit / Preview switch that opens the document a clicked path opens in a new tab — the rendering with the toolbar from #3252 that switches to the file's source and copies either. The URL (`previewTabUrl` beside `previewSrcFor`) names the pane's root and the file's path only, never the frame's `embed` flag, version, theme or token; an HTML page or an SVG, which is the file itself in a tab, gets no button, and neither does a pane with no root. A spec pins that none of the frame's parameters ride on the URL. The pane's own Preview frame is unchanged.

## mulmoterminal@11.7.0 — 2026-11-03

> **Setup guide:** [11.7.0 — Right-click a path to choose how it opens, and a tab shows the source too](https://receptron.github.io/mulmoterminal/guide/en/v11.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.7.0.html))

### A right-click on a file path chooses how it opens (#3256)

A file path printed in terminal output has been a link since 1.8; what a click did was decided for you (the pane first, then a route by extension). Part 2 of #3238: a right-click on such a path now opens the app's own menu with four items — open in the pane (what a click does), open in a new tab (the rendered document for Markdown, JSON and tables; for source, the in-app Files view in a tab of its own, addressed by query with the line; the one-file link for a picture or a PDF outside the cell), open in the Files view, and copy the absolute path (resolved against the cell's directory, `.` and `..` applied, in the separator a Windows cell prints). The link provider reports the link under the pointer through xterm's `ILink.hover`/`leave`, a `contextmenu` listener on the terminal element asks the one `TerminalLinkMenu` mounted in `App.vue` through a module ref, and off a link nothing is prevented, so the browser's menu stays. One behaviour change: xterm hands `activate` the mouseup of ANY button, so a right-click used to open the link as a click would; the provider now ignores an activation from any button but the main one. The menu focuses its first item, walks them with the arrows, closes on a pick, Escape, Tab, an outside pointer-down or a scroll, gives the focus back to what had it, and says the copy's outcome in a notice below the pointer. A disposed terminal takes its hover and its own menu request with it; the provider clears the hover only for the hovered link's own leave or release. Labels in the five UI languages under `src/i18n/fileLinks/`, pinned to one key set.

### A document opened in a tab of its own has a toolbar (#3252, #3259)

Part 1 of #3238. The Markdown, JSON and CSV/TSV documents a tab opens (Cmd/Ctrl+click, or the menu above) now carry a toolbar: a switch between the rendering and the file's source, and a copy button for each — the source copied as it is (the exact text, from a JSON data block the HTML parser never rewrote, final newline included), the rendering as text and as HTML in one clipboard write so a rich editor keeps the headings. The toolbar's script is one nonce-admitted constant under the `sandbox allow-scripts` policy the embeddable document already had; it reads its elements by position (the first children of `<body>`, which the file's raw HTML cannot precede) and treats everything after the wrapper as the rendering, since raw HTML can close the wrapper early. The Files pane's embedded preview (`embed=1`) gets no toolbar. Two findings on that script were fixed in #3259: hiding a view relied on `hidden` alone, which an author `[hidden]{display:block}` in the file overrides, so it now also appends `display:none !important` to the element's style attribute and puts the element's own style attribute and own `hidden` back exactly on show — touching only what it hid, so an element the file itself hid stays as it was; and "Copy preview" from the Source view cloned the rendering while hidden, so the `text/html` payload carried `hidden` — the clone is now taken while shown. The file's elements beside the wrapper are reached through `Element.prototype` and the prototype getters, since a `<form>` there shadows `el.style`, `el.hidden` and `el.nextElementSibling` with inputs of those names. A jsdom spec runs the script against the document `renderedTabDoc` builds and reads the `ClipboardItem` it writes.

### The name other Claude Code sessions message a cell by (#3241, #3245)

Claude Code keeps one entry per running process under `<claude home>/sessions/<pid>.json` with the `name` its `ListAgents` and `SendMessage` use (`myrepo-66`), its session id, pid and tmux pane. A Claude cell's header now shows that name as a small chip that copies it (#3237). `server/agents/claude/claude-peers.ts` (pure) parses an entry and picks the peer for a cell — the one in the tmux session MulmoTerminal named for it, else, among the peers naming no tmux session, the one claude knows by MulmoTerminal's id; of several, the entry written last — and `claude-peer-registry.ts` reads every claude home, keeping only entries whose process is alive and, where `ps` can say so, started when the entry says. The name is bounded at parse time (trimmed, a length cap, no control character), since it goes onto the wire, a tooltip and the clipboard. #3245: a plugin running `claude -p` from inside a cell inherits the pane and registers on it as `sdk-cli`, rewriting its entry more often than the idle terminal does, so the chip named a process nobody could see; an entry whose `entrypoint` says a program started it is now passed over, an entry saying `cli` or saying nothing is kept, and `sanitizePtyEnv` drops `CLAUDE_CODE_ENTRYPOINT` from every PTY's environment so a server started from inside an SDK-driven claude does not hand every cell `sdk-cli`.

### Windows cells link backslash and drive paths (#3243)

A tool on Windows prints `.claude\evidence\test.md` and `C:\work\app\src\a.ts`, and none of them became a link: the detector skipped a token without `/` and split at every `:`, which also cut the drive off `D:/w/b.ts` (#3236). With `windowsPaths` — on only when the cell's cwd is a Windows path — `\` separates, a one-letter drive followed by `\` or `/` stays on the token, and a leading `\\` (a UNC share) is not linked. What is underlined is what was printed; the click handler gets the `/`-separated form, so the pane, the routes and `pathWithinCwd` keep comparing the shape they already do.

### A path holding a space is linked whole when enclosed (#3247)

Whitespace ends a path token, so `/Users/me/My Docs/a.md` linked `Docs/a.md` only and a click opened `<cwd>/Docs/a.md`; quotes and brackets did not help (#3246). An enclosed span — `"…"`, `'…'`, `` `…` ``, `(…)`, `（…）`, `「…」` — is now linked whole when its text reads as one path: it starts from an anchor (`/` but not `//`, `~/`, `./`, `../`, or a drive or `\` form in a Windows cell), ends in an extension optionally followed by a location, holds no earlier word ending in an extension (so `./a.md and ./b.md` stays two paths) and no nested opener. The unenclosed case stays open.

### Files lists a linked folder as a folder (#3240)

A symlink or a Windows junction to a folder was listed as a file, because `listEntries` took "is a folder" from `Dirent.isDirectory()`, which describes the entry itself (#3235). The rule now lives in `server/files/browseEntry.ts` (pure): a directory entry is a folder; anything else asks the stat that follows links, which the listing already took for the size. A broken link stays a file of size 0. Containment is unchanged: entering a link that leads outside the project is still refused by `resolveContained`'s realpath check.

### The cockpit row menu is driven from the keyboard (#3260)

The roster row's ⋮ menu declared `role="menu"` but answered only Escape, from a window listener (#3257, found by Codex while reviewing #3256). Open, it now focuses its first enabled item; the arrows walk the enabled items and wrap, a disabled direction is skipped, Home and End jump, Tab closes, and the focus goes back to the ⋮ on close. The keyboard driver `useAnchoredMenu` had and `TerminalLinkMenu` had copied is one function, `menuKeydown` in `src/components/menuKeyboard.ts`, which all three call; `useFilesRowMenu.onMenuNav` and `pickerPanelKeys` keep their own `menuFocusMove` callers on purpose (Escape and Tab mean something else there).

### Windows: the server's own shutdown runs on every way of stopping it (#3251, #3255)

On Windows a signal sent to another process is `TerminateProcess`, so the SIGINT/SIGTERM handler that writes queued session state to disk before exiting (#2161) never ran for Ctrl+C in the launcher's terminal, `mulmoterminal stop`, `yarn dev`'s Ctrl+C and restart-on-save, or the browser's Stop button (#3234). Every one of them now reaches `requestShutdown()`, the same drain-then-exit, latched to run once: the signal handlers, `POST /api/shutdown` and an IPC `{ type: "shutdown" }` message call it; the launcher and `yarn dev` ask over the IPC channel they already open (`bin/child-shutdown.js`), falling back to SIGTERM and then SIGKILL at a cap; `mulmoterminal stop` POSTs `/api/shutdown` on the instance's port first (#3251). `yarn dev` itself ran under `concurrently`, whose Windows exit is `taskkill /T /F`; it now runs `scripts/dev.mjs`, which on Windows starts the two commands directly so each stops itself on the console's Ctrl+C, and on macOS and Linux runs `concurrently` with exactly the arguments it had (#3255, closes #3253).

### Volta: a cell's `yarn` and `node` go through the shim again (#3239, #3242)

`volta run` sets `_VOLTA_TOOL_RECURSION=1`, and a shim that sees it skips Volta's version choice, so `yarn` in a cell failed with `Volta error: Node is not available.` (#3233); only psmux had scrubbed it. The name now sits with the other launcher variables in `pty-env.ts`, which covers the tmux client, a running server's global environment and the probe server (#3239), and a new `volta` workflow runs a real tmux cell under `volta run`. `volta run` also puts `<volta>/tools/image/<tool>/<ver>/bin` at the front of PATH and the cell kept it, so bare `node` and `npm` skipped the shim and project pins were ignored; `sanitizePathEntries` now drops such a directory when the same PATH holds that Volta's shim directory (#3242).

### Under the hood (#3249)

- `PSMUX_SCRUBBED_NAMES`, `tmuxPsmuxScrubbedNames` and the `extraNames` parameter of `isScrubbedGlobalEnvEntry` are gone: the list held only Volta's marker, which #3239 put under the shared rule every multiplexer reads (#3249).

## mulmoterminal@11.6.0 — 2026-11-02

> **Setup guide:** [11.6.0 — Panes stack, and a conversation keeps the name you gave it](https://receptron.github.io/mulmoterminal/guide/en/v11.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.6.0.html))

### The right pane's panes stack (#3217, #3221, #3224, #3227)

A cell's right pane is still one slot on screen, but the panes opened in it now stack: closing the one on screen shows the one it covered, so the conversation opened over Files and then closed brings Files back, with its tabs, expanded folders and scroll (#3213). Opening a pane already in the stack moves it to the top, so each pane is in it once. The question pane is not stacked: it covers the top pane while its question is open, and is not remembered across a reload. `localStorage["pane_open_by_session"]` holds a stack per session; a value stored by an earlier build reads as a stack of one. The conversation takes the full row whenever it becomes the pane on screen, and no other pane inherits that. Files is saved before anything unmounts it, a question covering it included. The rules are the pure module `src/components/rightPaneStack.ts` (#3217).

Three races in the same code, all older than the stack, were fixed with it. Several right-pane actions await the Files pane's save before they commit, and a later one could finish first and then be overwritten by the older one: the re-root watcher (which moves the pane to the enlarged cell) and the pane requests (`toggleRightPane`, `openPaneFor`, `openCanvasFor`) now carry run counters and commit only while they are the latest (#3221). A conversation taken full width on one cell made the next cell's Tools cover its terminal after a zoom move; the watcher now clears full width when it moves the pane, except for a conversation asked for on a cell that is not enlarged, where the takeover is the request (#3224). A Files close whose save finished after a pane pressed meanwhile was dropped, leaving Files under Tools in the stack: `FilesPane` now emits `closing` with the save while still mounted, and the grid applies both the press and the close whichever lands first (#3227).

### The name from `/rename` is the session's name (#3226, #3231)

Claude Code's `/rename` writes a `custom-title` record into the transcript, and nothing here read it (#3211). It is now a title tier on every surface: the resume list and the command palette (#3226), then the grid cell header, the roster row and the palette's recently-closed entries (#3231). Order: memo, `/rename` name, live AI title, on-disk `ai-title`, last prompt, first user message. The last `custom-title` wins and an empty one clears the name; a `/clear`ed session reads none. `customTitleOfRecord` in `server/session/transcript/transcript.ts` is the one rule both folds use, and the summary fold's sidecar version is bumped so sidecars written before are refolded rather than read as "no name". A large transcript whose tail window holds no custom title is scanned once for the record type as raw bytes, and the answer cached. The cell header takes the name from the detail fetch (mount, reconnect, turn end), so a rename typed while a cell is open shows on the next fetch rather than at once.

### A filter box on the resume list (#3232)

The launch form's resume list can hold dozens of conversations and had no way to narrow it (#3230). From `RESUME_FILTER_MIN_ROWS` rows up it has a filter box above it: every space-separated word must be in the title, in any order, case-insensitive, plain text; an empty result shows a one-line message. The query is cleared when the directory or agent changes and kept when the same list reloads. `filterResumable` in `src/components/resumeFilter.ts` is pure, and the fetch and the server are unchanged.

### A switch for the "Viewing history" banner (#3223)

Settings gains **Show the "Viewing history" banner** under Terminal scroll speed, stored per browser like the scroll speed and return-on-submit switches (#3212). Unticked, the yellow banner shown while a pane is in tmux copy-mode is not drawn; copy-mode detection, the Back to input button and `q` are untouched, and the default stays shown. The copy-mode strings moved to `src/i18n/terminalCopyMode/`.

### Files: Reload re-reads every folder already read (#3228)

The Files pane's Reload button re-read the root only, and the listing carry-over kept every folder already read, so a file added to an expanded or once-opened folder from a terminal or an agent never appeared (#3215). `useFilesTree` gains `refreshAll()`: the root, then every directory already read under it, parents before children, open or collapsed; a folder never opened is read when it is opened, as before. Reading stops when the root cannot be read or the pane moves to another root meanwhile, and when two reads of one directory are in flight at once (the button's and a file operation's) only the latest lands, in the root generation it was asked in.

### Mermaid fences in the PDF export (#3216)

A `mermaid` fence the Canvas draws as a diagram went to the PDF as a code block (#3214). `exportPdf`'s non-Marp branch now goes through `server/backends/plugins/markdown-pdf.ts`: each fence becomes the Markdown Preview's placeholder, mermaid's single-file build is put into the headless page from the installed package, and the Preview's own drawing text runs there before `page.pdf()`. On paper a drawn diagram stands alone; a fence mermaid cannot parse keeps its code block under the error line. A drawing that does not settle within `DIAGRAM_DRAW_TIMEOUT_MS`, or cannot run at all, is logged, the page navigates to `about:blank`, and the document is printed as the blocks it always was. Maths and the Marp branch are unchanged.

### Under the hood (#3210, #3222, #3208)

- The launcher and bot-job ptys go through the shared pty relay (`wireAgentPtyRelay`, with `loggedAs` for the exit line's word), which closes code-scanning alert #233; the old and new code were run side by side over generated inputs with no difference (#3210).
- The generated-input specs share one 32-bit seeded generator, `test/helpers/seededRandom.ts`: the hand-rolled steps in doubles had collapsed onto a short period, so three specs repeated about half of the cases they counted. Its spec pins a golden vector and fails if the multiplier is spelled in any other spec file (#3222).
- The 11.5.0 setup guide gained its screenshots (#3208).

## mulmoterminal@11.5.0 — 2026-10-28

> **Setup guide:** [11.5.0 — The usage gauge works wherever you start](https://receptron.github.io/mulmoterminal/guide/en/v11.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.5.0.html))

### Codex cross-review verdicts on the board (#3197)

A PR card on the experimental board also shows the latest `CODEX VERDICT:` comment as `Codex N: LGTM` or `Codex N: changes requested`, where N counts the verdicts. `server/git/codexVerdict.ts` (pure) reads them from the `comments` and `reviews` of the same `gh pr list` row, counting only `OWNER` / `MEMBER` / `COLLABORATOR` authors; only the open list asks for `comments`, so merged cards show no chip. The verdict line names the head it judged (`CODEX VERDICT: LGTM (head <sha>)`); the chip is green or red only when that sha is a prefix of `headRefOid`, otherwise muted with "for an older push" or "push not named". The existing review round and the columns are unchanged.

### The usage probe runs in its own folder, and MulmoTerminal trusts it (#3203, #3207)

The hidden `claude` behind the 5h / 7d gauge ran in the workspace, which is wherever `npx mulmoterminal` was started. Started in the home directory, Claude Code never saves folder trust ("home trust is session-only"), so every probe stalled on the trust dialog, the gauge stayed `n/a`, and the tooltip's advice to accept the prompt "in its folder" could not work and named no folder (#3200). Every probe — default login, accounts, rotation tokens — now runs in `~/.mulmoterminal/probe` (`server/agents/probe/probe-cwd.ts`); the `/api/rate-limits` body carries `claudeProbeCwd`, and the trust-prompt tooltips name the folder in all five locales. Transcript removal (#1010) and the boot-time stray sweep (#3152) follow the probe there, and the sweep still covers the workspace (#3203).

Nobody runs `claude` in that folder by hand, so every login would have needed a person to accept the dialog there once (#3206). Right before each probe spawn, after making the folder, MulmoTerminal now writes `projects[<folder's real path>].hasTrustDialogAccepted: true` into the config of the login the probe runs on — an account's own `CLAUDE_CONFIG_DIR/.claude.json`, else the default `~/.claude.json` (`server/agents/probe/probe-trust.ts`). The write happens only when the key is not already true, re-serialises the file in one step keeping key order, the entry's other fields, indentation and the trailing newline, is written beside the TARGET of the config path so a dotfiles symlink stays a link, keeps the file's mode, and lands by rename. Only a READ that finds the key is remembered, so a write that Claude Code's own save overwrote is made again on the next probe. A probe folder replaced by a symlink gets no trust (it would resolve to a directory that is not MulmoTerminal's). A missing, unreadable or non-JSON config is left alone and nothing is created; the probe still runs and the tooltip stays as the by-hand fallback (#3207).

### Codex's own threads are left out of the resume list (#3199)

The launcher's "resume a codex conversation here" list was filling with untitled **Guardian review** rows (#3198): codex persists its guardian approval reviews and memory consolidation as child threads carrying the parent's cwd. The gate now decides the way codex itself does — `session_meta.source` is a string or `{"custom": …}` for a frontend, and `{"subagent": …}` or `{"internal": …}` for anything codex spawned for itself (upstream's `SessionSource::is_non_root_agent()`), so a kind of machinery codex adds later is caught without a change here; the `thread_source` deny-list stays for `automation`, which the app starts with a frontend `source`. New pure module `server/agents/codex/codex-thread-origin.ts`.

### Windows with psmux (#3202, #3205)

- A Codex installed with npm (`codex.cmd`, no `.exe`) ended a new cell at once with `psmux: can't find session` (#3201): psmux starts a `--` command with `CreateProcessW` itself and cannot run a batch shim. `resolveTmuxPaneLaunch` in `server/infra/process/resolve-bin.ts` now makes the same decision the direct spawn has made since #798 — the `.exe` by its absolute path, a batch shim through `cmd.exe /d /e:ON /v:OFF /c` with the quoted command line in `MULMOTERMINAL_BATCH_COMMAND_LINE` — for the pane's program (#3202).
- Every new cell on psmux 3.4.0 opened with `1 config warning(s): … unknown option 'terminal-features'` (#3204). The `set -as terminal-features '*:hyperlinks'` line, which tmux needs to forward OSC 8 hyperlinks, is left out of psmux's conf (`tmuxConfLinesFor(psmux)`), and the live `terminal-features` command is not sent to psmux, which forwards OSC 8 without a declaration (#3205).

## mulmoterminal@11.4.0 — 2026-10-26

> **Setup guide:** [11.4.0 — A board for your issues and PRs](https://receptron.github.io/mulmoterminal/guide/en/v11.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.4.0.html))

### The GitHub board, experimental (#3175, #3178, #3181, #3183, #3187)

`/github/board`, opened from **Open the board (experimental)** on `/github`. Per configured GitHub repo, each piece of work is a card in To do, Implementing, In review, Ready (QA) or Merged, joining an issue to the PR that closes it (`closingIssuesReferences`, else the issue number in the branch name when that issue is open) and to the live cells on its branch (`GET /api/github/board`). Draft, failing CI or changes requested is Implementing; CI pending or an unreviewed head commit is In review; otherwise Ready. The review round counts distinct commits that received a review (#3175).

- **Detail panel** (#3178): pressing a card opens the issue body and labels, the PR's per-check state, reviews and body (`GET /api/github/board/detail`, a repo outside `prRepos` is a 404), and the card's cells; GitHub is a link inside it. Bodies render through `MarkdownProse` with images as links.
- **Start from the board** (#3181): a To do card's start button cuts the issue's worktree and starts the picked agent with the issue text sent at once, staying on the board. `POST /api/issues/start` takes an optional boolean `run`; the `/github` rows still leave the seed as a draft.
- **Live** (#3183): cell state follows the grid's `sessions` feed; a card with a waiting cell gets an amber border and "Waiting for you"; the board reloads every minute while visible and a few seconds after one of its cells finishes a turn; a failed reload keeps the cards.
- **Answer from the board** (#3187): each cell in the panel shows its current screen (`GET /api/terminal/:sessionId/screen`) and takes a one-line reply with Enter (`POST /api/terminal/:sessionId/reply`, the phone's sanitized sender, which never clears the input box). Claude's question dialog shows as buttons when the question pane is on; a permission prompt is answered in the terminal.

### Bot jobs: a remote bot's Python job in an approved terminal (#3184, #3192)

A remote agent (GrokBot) can submit Python through MulmoServer's bot entrance (receptron/mulmoserver#360). The `botJob` handler writes the script under `~/.mulmoterminal/bot-jobs/<sessionId>/` and opens a Shell cell that shows the script and the command line with control bytes drawn visibly, then asks `Run this job? [y/N]`; nothing runs without a typed `y`. It answers the exit code and the last 200 KiB of output. Off unless `botJobs.enabled`, read per job; the cell opens with no tab open and is pinned against the detached-session reaper until the job has an outcome (#3184). Settings → Integrations → **Bot jobs** holds the switch, the interpreter (`botJobs.python`) and the bot tokens; a token can be created only while the mobile remote is connected, and its secret is shown once with the two addresses to give the bot (#3192).

### Terminal cell widths match tmux (#3174, #3186, #3190, #3193, #3195)

The browser now counts each character's width the way the server's tmux does, so emoji, flags, skin tones, ZWJ sequences and Hangul jamo no longer shift the rest of a row. At start the server measures the running tmux's widths and its grapheme-folding rule (3.4, 3.6, 3.6a), checks the live server is the same version, and serves the table at `/api/config/terminal-widths`; xterm uses it through a custom Unicode provider (#3174). A tab that loaded before the measurement ended adopts the late table and the server redraws the client (#3186), without blocking the event loop (#3190). On Windows the same is done for psmux 3.4, whose widths come from its pinned `unicode-width` (#3193). A cell stops folding once its bytes would pass tmux's per-cell limit — 21 bytes in tmux 3.4 and 3.5, 32 in 3.6 and psmux (#3195).

### Refuse requests to a host the server does not answer to (#3191)

Every HTTP request is refused with `403` unless it is addressed to localhost or a name in `MULMOTERMINAL_HOST` / `MULMOTERMINAL_ALLOWED_ORIGINS`, against DNS rebinding. Before, a rebound page could read `/api/sessions` and `/api/config`. Opening by an unlisted LAN address behind a wildcard bind now gets a 403 naming the setting, instead of a page with no terminal.

### Shared plugins follow the app's language (#3171)

Shared plugins get the app's display language instead of a fixed `en`, and collections and accounting take the language picked in the app rather than the browser's. `zh-CN` and `zh-TW` map to the plugins' `zh` dictionary.

### psmux: the warm pool is turned off (#3169)

On psmux 3.3.1+, `warm off` goes into the conf and to every running session. Every cell's `new-session` carries `-e`, which never claims a spare shell, so the spares only held memory and restarted on every resize.

### Dependencies (#3176)

`@gui-chat-plugin/jinglescript` and `jinglescript` 0.11.2, `@gui-chat-plugin/spreadsheet` 5.0.1, `@google/genai` 2.31.0, `@modelcontextprotocol/sdk` 1.32.2, `puppeteer` 25.16.0, `knip` 6.43.0.

## mulmoterminal@11.3.0 — 2026-10-22

> **Setup guide:** [11.3.0 — Decide a plan on a page](https://receptron.github.io/mulmoterminal/guide/en/v11.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.3.0.html))

### A plan as a page you decide on (#3163, #3168)

New bundled skill `mulmoterminal-html-plan`. Asked for a plan, the agent lays it out as a page in the Canvas — what is settled, what it assumed, and each open choice as mockups or controls side by side — and the page's button hands the decisions back as the user's next message. The page is presented with `presentHtml`'s `submit: "direct"` (from `@mulmoclaude/html-plugin` 5.2.0, receptron/mulmoclaude#3592) and its button carries the key the host puts in the page's URL, so the decisions arrive without a confirmation step. A page the agent did not write for this — one opened by `path` — a post without the key, or a second press within a few seconds shows the confirmation bar first (from 5.1.0, receptron/mulmoclaude#3583). When the terminal cannot take the text, it stays in the bar with the reason. #3168 also takes `@mulmoclaude/core` 5.13.0, which html-plugin 5.2.0 requires.

### Edit a video by asking (#3160)

New bundled skill `mulmoterminal-video-edit`: cut, join, speed, sound (even out, replace, mix), vertical 9:16, a still, subtitles made from speech (`whisper-cli`, reusing voice input's model) and on-screen text (ASS), all with ffmpeg. The original is never changed; the result is a new file beside it, opened in the pane with `showInPane`, with the `.srt` and `.ass` kept beside it to edit and draw again.

### Charts (#3164, #3165)

`@mulmoclaude/chart-plugin` 4.6.2. Word clouds are drawn by `@modernized/echarts-wordcloud` and take its `shape`; they export to PNG but no longer to SVG, and keep one colour per word. A map drawn from a sheet range no longer paints its no-data regions as the largest, and 3D axis labels read on the dark theme. The spreadsheet guide's word-cloud picture is retaken.

### Docs (#3161)

The spreadsheet guide (en/ja) shows what the charts and the table-answering formulas look like, with the requests that produced them.

## mulmoterminal@11.2.0 — 2026-10-22

> **Setup guide:** [11.2.0 — Formulas that answer a table](https://receptron.github.io/mulmoterminal/guide/en/v11.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.2.0.html))

### Spreadsheet engine 5.0.0: formulas that answer a table (#3157)

`@gui-chat-plugin/spreadsheet` goes from 4.2.5 to 5.0.0. A formula can now answer a table that spills into the cells to its right and below, as dynamic arrays do in Excel 365: `SORT`, `SORTBY`, `FILTER`, `UNIQUE`, `GROUPBY`, `PIVOTBY`, `TAKE`, `DROP`, `HSTACK`, `VSTACK`, `TRANSPOSE`, `SEQUENCE`, or a bare range such as `=Data!A1:C10`. A blocked spill shows `#SPILL!`; other formulas and charts drawn from the sheet (presentChart `source`) read the spilled cells like any others. Only the formula is saved.

Also new: `LET`, `LAMBDA`, `MAP`, `BYROW`, `BYCOL`, `REDUCE`; `LINEST`, `LOGEST`, `GROWTH`, `FREQUENCY`; `FORECAST.ETS`, `EMA`, `DECOMPOSE`, `AUTOCORREL`; chi-squared, F, z, ANOVA, Mann-Whitney, Wilcoxon, Kolmogorov-Smirnov and Shapiro-Wilk tests, Spearman and Kendall correlation, and many distributions; the `.EXC` names; `SUMPRODUCT`, `MMULT`, `MINVERSE`; and `RAND`, `RANDBETWEEN`, `RANDARRAY`, which give the same numbers on every calculation so the agent and the page agree. The engine needs an ES2023 runtime (Node 22+), which MulmoTerminal already requires.

The spreadsheet guide's "Functions you can use" is updated for 5.0.0 (it had also said whole-column ranges such as `A:A` were unavailable; they already worked), and the data-analysis skill no longer tells the agent that a workbook function cannot take a whole column.

### Dependencies (#3157, #3158)

`@codemirror/merge` 6.12.3, `@mulmoclaude/core` 5.12.1, `material-symbols` 0.48.1, `puppeteer` 25.15.0, `vite` 8.3.5, `typescript-eslint` 8.72.0, `knip` 6.42.1, and a lockfile refresh.

## mulmoterminal@11.1.0 — 2026-10-21

> **Setup guide:** [11.1.0 — Folders at a glance, more charts, and a quieter usage gauge](https://receptron.github.io/mulmoterminal/guide/en/v11.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.1.0.html))

### The usage gauge can be switched off, and measures as often as you say (#3155, #3153)

The 5h / 7d gauge measures Claude by starting a hidden `claude` that makes one API call, and that call counts against the windows it measures. Two global settings, both in Settings → **Grid header read-outs** and in `~/.mulmoterminal/config.json`:

- `usageGauge` (on unless `false`): off hides the gauge and measures nothing. The refresh route refuses to measure too, so a tab opened before the switch cannot keep the probe running.
- `usageProbeIntervalMinutes` (whole minutes, default 10, 2–60): how old Claude's reading may get before it is measured again, for the default login, accounts and rotation tokens alike.

Both are read on every refresh, so a change applies without a restart.

### A symlinked workspace no longer piles up probe conversations (#3156, #3152)

Claude names a project's transcript folder after the real path of its working directory, while MulmoTerminal looked under the path as given. With a symlinked workspace (`CLAUDE_CWD` / `~/mulmoclaude`), the usage probe's transcript was never found to delete, and a `reply with the single character: .` conversation was added to `claude --resume` with every probe. The folder is now worked out from the real path (`realpathSync.native`, which also takes the case the disk spells), so the same fix reaches `--resume`, the roster and the cost views. Probe transcripts already left behind are removed at start-up when the name, the content and their age (ten minutes) all say probe.

### psmux: cells survive a server restart on Windows (#3133, #3117)

[psmux](https://github.com/psmux/psmux), the native Windows tmux (`winget install -e --id marlocarlo.psmux`), is detected from `tmux -V` and used like tmux. On psmux 3.4.0 or later the client gets `PSMUX_VT_INPUT=1`, so Enter after a paste and a double Esc work; terminals use Unicode 11 widths so emoji line up; Volta's recursion guard is kept off the psmux server. An older psmux is warned about at start-up, and the CLI doctor suggests psmux when tmux is missing. Real tmux behaves as before.

### Files pane: a folder in the file area (#3131, #3120; #3135, #3134; #3139, #3136)

- With no file open, the file area shows a folder: the pane's own at first, then the one last clicked in the tree. **List** shows folders first with sizes; **Gallery** shows pictures, videos, sounds and PDFs as tiles. **Include subfolders** reads a few levels below, each folder under its own heading. The choice of list or gallery is kept per browser.
- Moving in the folder view opens the tree down to that folder, and the tree highlights the folder on show.

### Files pane: JSON (#3141, #3137)

A `.json` is offered the Canvas (MulmoScript) view only when its root has `$mulmocast`; an ordinary JSON file no longer opens there as "not a valid MulmoScript". `.json` gets a Preview of its own, indented in the app's colours.

### The side-by-side view survives a trip to another cell (#3132, #3122)

The Files pane's side-by-side switch is part of the pane's saved state, so it is still on when you come back from a cell whose right pane is not files, and one cell's switch no longer carries over to the next cell's file.

### Charts: chart plugin 4.2.0 – 4.5.0 (#3128, #3140, #3145, #3151, #3154)

`@mulmoclaude/chart-plugin` `^4.5.0`:

- **4.2.0**: the agent knows how to write the charts an analysis asks for (boxplot, Pareto, two value axes, waterfall, fitted line, average line and span, correlation matrix, calendar heatmap and more); a chart redraws when its card's width changes.
- **4.3.0**: `ecStat:regression` and `ecStat:histogram`, so a fitted curve and a histogram are drawn from a sheet's raw columns and follow it.
- **4.4.0**: a chart that cannot be drawn is refused with its reason before anything is shown; number and date formats; clustering and a box per column; cross tables, long tables and several ranges as a source; chart height and cards side by side; dark cards, SVG and CSV export; Japan and world maps; 3D. Cards follow the app's dark theme (`PluginFrame` no longer puts a white surface under the chart).
- **4.4.1**: `columns` is the most cards per row, so a narrow Canvas shows fewer, down to one.
- **4.5.0**: word clouds.

### The data-analysis skill uses them (#3129, #3121; #3143, #3142; #3147, #3146; #3150, #3149)

`mulmoterminal-data-analysis` lays the sheet out so each of these charts follows edits (`COUNTIFS` histograms, quartile blocks, `CORREL` cross tables with `layout: "matrix"`), fits curves and bins histograms with the transforms, clusters on standardised columns, names map regions as the map has them, uses `groupBy`, `sources`, formats, `columns` and `height`, fixes and presents again a chart that was refused, and groups rows once: with the clustering transform, or with a group column the script computes when you want each row's group as data.

### Spreadsheet engine 4.2.4 – 4.2.5 (#3118, #3119)

`@gui-chat-plugin/spreadsheet` `^4.2.5`: date functions (`YEAR`, `DATEDIF`, `EOMONTH`, …) read date-like text (`2025-01-15`, `2025-01`, `Jan 2025`, `2025年1月`) as a date while the cell stays text; the cell editor keeps a typed date; `TEXT(A2,"yyyy-mm")` formats a date; lowercase and Japanese date formats in a cell display correctly.

### Self-hosted GitLab and prRepos: when a change applies (#3126, #3127, #3130)

The guides, the config skill and the unknown-host message now say what the code does: a change saved in Settings applies at once, and a hand edit of `gitlabHosts` or `prRepos` applies on **Reload config file** (or a restart). The unknown-host message names Settings → GitHub and GitLab instead of "restart".

### Documentation (#3124, #3125, #3138, #3148)

- The GitHub guide gains a screenshot, a "Reading the screen" walk-through and a three-step start, with GitLab in its own section.
- The README's Demo section links the chaptered complete guide video.
- The alternatives pages and `facts.json` include Codealong.
- CLAUDE.md: never stop a tmux server not named by absolute path.

## mulmoterminal@11.0.0 — 2026-10-19

> **Setup guide:** [11.0.0 — Ask your data a question](https://receptron.github.io/mulmoterminal/guide/en/v11.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v11.0.0.html))

Analysis by conversation (#3090) is complete: a CSV, TSV or Excel file goes into a spreadsheet, is analysed with Node or with the sheet's own functions, is drawn as charts that follow the sheet, and a good analysis is kept as a skill. This release closes what a stress test of fifteen analysis requests found (#3113).

### The data-analysis skill after the stress test (#3114, #3113)

- The skill is chosen for a question a data file answers ("is B better than A", "what comes next month"), not only for "analyse this file"; the answer comes with the spreadsheet and charts behind it.
- An Excel file (`.xlsx`) is read with `exceljs` in the analysis's own working directory; a large one is aggregated with its streaming reader, never made a collection (collections read CSV / TSV).
- After writing a collection the agent checks it with `getSchema` and, if it is unknown, validates the schema against `schemaDocs` before falling back to a script.
- `presentSpreadsheet` now replies with the formula cells that calculate to an error (below); the agent fixes them and presents again until none are left that it did not mean.
- A kept skill takes the input path (and worksheet) as arguments and keeps `exceljs` in its `package.json`.

### Spreadsheet engine 4.2.1 – 4.2.3 (#3114, #3116)

`@gui-chat-plugin/spreadsheet` `^4.2.3`:

- **Text cells are text** (GUIChatPluginSpreadsheet#141): `2025-01` was read as 2025, so a `SUMIFS` over a month column put the whole year's total in every month, with no error showing; `Tokyo, Japan` read as 0. A number is read only when the whole text is one as typed (`1,200`, `25%`, `$1,000`).
- **`presentSpreadsheet` reports formula errors** (GUIChatPluginSpreadsheet#131): the reply names the cells that calculate to an error, since the saved file holds formulas, not results.
- **Sheets that read each other** calculate each cell once (GUIChatPluginSpreadsheet#134); a workbook function that ran out of time no longer takes later calculations down (GUIChatPluginSpreadsheet#131).
- **`ROW`, `COLUMN`, `ROWS`, `COLUMNS`** (GUIChatPluginSpreadsheet#139); **unquoted sheet names in any script** such as `=基準!B1` (GUIChatPluginSpreadsheet#138); **`VLOOKUP` / `HLOOKUP` / `INDEX` over `$` ranges** (GUIChatPluginSpreadsheet#133); parentheses and text in arithmetic (GUIChatPluginSpreadsheet#135); and eight more calculation fixes in 4.2.1.
- The guides' function list is as of 4.2.3.

## mulmoterminal@10.10.0 — 2026-10-19

> **Setup guide:** [10.10.0 — Several machines on one phone, and charts that follow a spreadsheet](https://receptron.github.io/mulmoterminal/guide/en/v10.10.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.10.0.html))

### Several machines under one Google account (#3106, #3092)

- Each machine now has its own remote-host channel instead of every machine sharing `mulmoterminal`. The channel is decided once per account on that account's first connect and kept in `~/.mulmoterminal/remote-host.json`, one record per account, reused only when the uid and the hostname both match (`server/backends/remoteHost/hostIdentity.ts`, pure; `hostIdentityResolver.ts`, `hostIdentityFile.ts`).
- A machine whose `users/{uid}/hosts/mulmoterminal` doc predates machine ids keeps `mulmoterminal`, so a one-machine user's phone pick and notification links are unchanged. Every other machine, a new account's first included, takes `mulmoterminal-<8 hex>`.
- A resolution superseded by a newer one neither writes nor applies; writes are queued and merge with what is on disk; the file read is bounded and a read error other than "missing" refuses rather than minting a new id.
- `currentHostId()` is per account and empty until decided: the session-activity publisher skips while it is empty and tears down every location it wrote for the account, and Web Push omits the host id.
- Needs `@mulmoclaude/core` 5.12.0 (`resolveHostId`, `HostRunnerOptions.machine`). The phone's host list, the delete button and the 30-day cleanup ship in MulmoServer. The phone guide has a "More than one machine" section, including how to fix two machines already sharing one channel.

### Charts follow a spreadsheet; the spreadsheet follows its file (#3099, #3096; #3105)

- `@mulmoclaude/chart-plugin` 4.1.0 lets `presentChart` take a `source` range. `server/backends/plugins/chartSources.ts` implements its `sources.read` with the spreadsheet plugin's `readCalculatedRange`, accepting a workspace-absolute path as well as `artifacts/…`; `executeContextFor` passes `sources` to `presentChart` only.
- `server/backends/files/fileChange.ts` watches workbook files under scope `chart` (#3099) and scope `spreadsheet` (#3105), and the chart view is wrapped in a runtime scope, so an open chart redraws and an open spreadsheet (plugin 4.2.0) re-reads when the file changes.
- The data-analysis skill writes statistics as formulas and draws sheet data with `source`.

### Workbook functions in the data-analysis flow (#3112, #3097)

- `@gui-chat-plugin/spreadsheet` `^4.2.0`: workbook functions (JavaScript in the sheet's `functions`, run in QuickJS with no files, network or DOM, in a lazily loaded chunk) and new statistics functions.
- The skill lists the 4.2.0 functions, prefers a workbook function over a pasted value for a method no built-in has, draws a regression line from a `TREND` / `FORECAST.LINEAR` column, and carries `functions` through re-presenting and keeping a skill. Guides gain "Functions of your own".

### Open a CSV / TSV as a spreadsheet from the Files pane (#3111, #3110)

- **Open as a spreadsheet (copy)** on a `.csv` / `.tsv` row reads the file through the pane's contained route, converts it to one `Data` sheet (`src/composables/csvSpreadsheet.ts`, pure: plain decimals become numbers, other text is kept, a leading `=` gets a `'`, over 5,000 rows is refused) and saves it with `presentSpreadsheet` onto the cell's Canvas. The CSV is never written.
- `parseDelimited` / `delimiterForExtension` moved to `common/delimited.ts`; `CanvasCard` gains an optional `title`. `TerminalGrid.openCanvasFor` re-checks for a card after an enlargement, which had shown "Canvas is not enabled" for a just-seeded card.

### The launch form suggests folders and refuses a missing one (#3102, #3098)

- The Working directory field lists subdirectories after a one-second pause (Up/Down, Tab or click to take, Esc to close), from a new `GET /api/dir-suggest?path=` (`common/dirSuggest.ts`, `server/files/dirSuggestion.ts`, `server/files/dir-suggest-route.ts`).
- A directory that does not exist disables the play button and Enter, using the same rule as the server's existing refusal; when the check cannot answer, the launch proceeds and the server decides as before.

### Large CSVs are aggregated through a collection (#3109, #3104)

- Above about 5,000 rows the data-analysis skill makes the CSV a read-only collection and aggregates it with `manageCollection queryItems` (DuckDB over the whole file); without `manageCollection`, a script streams the file. The guides gain "A large file".

### Keep an analysis as your own skill (#3108, #3107)

- The skill's new step 6 offers to save a satisfying analysis as a user skill (`~/.claude/skills/` or the project's `.claude/skills/`), generalised to any file of the same shape and checked against the original file before handing over. Names avoid the `mulmoterminal-` prefix and the skill never writes a `schema.json`.

### Docs and dependencies

- The spreadsheet guide walks through a full analysis with screenshots (#3103, #3101).
- Dependency update (#3100): `jsdom` 30 (tests only), `@gui-chat-plugin/spreadsheet` 4.1.0, `@mulmochat-plugin/generate-image` 2.1.0, `@mulmoclaude/chart-plugin` 4.1.0, `@mulmoclaude/core` 5.11.4 (now 5.12.0 via #3106), `vue-i18n`, `eslint`, `knip`, `typescript` `^6.0.3`.

## mulmoterminal@10.9.0 — 2026-10-19

> **Setup guide:** [10.9.0 — Spreadsheets on the Canvas, and a folder as a gallery](https://receptron.github.io/mulmoterminal/guide/en/v10.9.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.9.0.html))

### Spreadsheets on the Canvas: `presentSpreadsheet` (#3078, #3076; #3089)

- `@gui-chat-plugin/spreadsheet` is registered in `plugins/plugins.json` and `src/plugins-registry.ts`. An agent puts a spreadsheet with live formulas on the Canvas; editing a cell recalculates it in place, and **Excel** downloads it as `.xlsx`.
- A sheet is saved as `artifacts/spreadsheets/YYYY/MM/<id>.json`. Edits on screen reach the existing `/api/plugin/presentSpreadsheet` route through `useRuntime().dispatch`, and the package's `execute` writes them back to the same file. No server code was added.
- Classified as `render` and in `AUTO_ALLOWED_TOOLS`, like `presentChart`: it writes one artifact and shows it, with no external call.
- The plugin is now at 4.0.2 (#3089), which fixes function names containing a digit (`LOG10` returned `#ERROR!`) and declares `engines.node >=22` again.

### Tool calls with a View-only `kind` are refused (#3082, #3080)

- `server/mcp/broker.ts` sent the model's arguments to `POST /api/plugin/<tool>` unchanged. That route also takes a View's `dispatch`, which routes on `kind` to View-only writes (`saveHtml`, `saveShape`, `saveSpreadsheet`, mulmoscript's `save`), so a model could make the same write as the screen's Save, without a prompt in a grid cell.
- The broker now refuses a call carrying `kind` when the tool's definition does not declare `kind`, or when its value is outside the declared `enum` (`server/mcp/view-dispatch-kind.ts`, a pure function). `google` and `manageAccounting`, which declare `kind`, are unchanged. A refusal is reported like an unavailable tool (`isError`) and recorded as failed in the call history. The View path and each plugin's routing are untouched.

### Artifact paths in a tool's reply are absolute (#3085, #3084)

- In a project cell, `presentSpreadsheet` replied with `artifacts/spreadsheets/….json`, relative to the workspace, which the agent in the project directory could not read. The broker now rewrites `artifacts/…` paths in the text returned to the agent into the workspace's absolute path (`server/mcp/narration-artifact-paths.ts`). The `data` sent to the GUI keeps the relative path the View reads and writes. It also applies to `presentChart`; STL / USDZ already replied with absolute paths.

### A bundled skill that turns a CSV into a spreadsheet and charts: `mulmoterminal-data-analysis` (#3093, #3091; #3095, #3094)

- The skill reads a CSV or TSV without loading it whole, reports its columns and empty values, computes summary statistics with Node (`simple-statistics`, `csv-parse`, installed in a temp directory), and presents a spreadsheet and charts. Figures the user may change go in formulas; statistics the sheet lacks go in as values marked as computed. Its scripts are copied to `<workspace>/artifacts/analysis/YYYY/MM/<id>/`, never into the user's repository. Listed in `BUNDLED_SKILL_NAMES`.
- Reading the sheet again after the user edits it re-presents the whole sheet with `presentSpreadsheet` rather than writing the file (#3095): an open Canvas does not re-read the file, and its next edit would overwrite the agent's change. The re-presented sheet is a new spreadsheet.
- A guide page, `docs/guide/{en,ja}/spreadsheet.md`, covers turning it on, editing, the function list, what to ask for and the limits (#3088, #3086).

### The Files pane opens a folder as a gallery (#3081, #3079)

- **Open as gallery** on a folder row shows that folder's own pictures (SVG too), videos, sounds and PDFs in natural name order, a page of 60 at a time with **Show more**. Videos and sounds play in their tile, one at a time. A click shows a tile large, with ←/→ round the folder and Esc back to the grid, then closed.
- The gallery is drawn over the file area, so nothing under it is unmounted. Opening any file (the one in front too), a re-root, and a rename or Trash of the folder or a folder above it close it; a change among its own files reads it again.

### Preview / Canvas carries to the next file, per session (#3077, #3075)

- Turning from a Markdown file in Preview or on the Canvas to another file used to open the next one in the editor. The view now carries to the next file opened in the right pane, remembered per session of the cell beside it and kept across a reload; a file's own remembered view still wins, and a file that cannot use the view opens in the editor. The full-screen `/files` view and path:line links are unchanged.

### `FilesPane.vue` split into smaller pieces (#3087, #3083)

- The tree row, splitter, tab strip, row menu, unpreviewable view and two header buttons are components; the git wiring and the startup restore are composables. Rendering and behaviour are unchanged, checked by mounting the old and new pane over the same scripted session and comparing what they render.

## mulmoterminal@10.8.0 — 2026-10-17

> **Setup guide:** [10.8.0 — Your own pictures behind a busy terminal](https://receptron.github.io/mulmoterminal/guide/en/v10.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.8.0.html))

### `playfulMedia`: your own GIFs, images and videos in playfulEffects (#3074, #3073)

- `playfulMedia` in `~/.mulmoterminal/config.json` adds the user's own files to the pictures playfulEffects draws behind a busy terminal: `{ "builtIn": false, "files": ["~/heat/fire.gif", { "file": "./clip.webm", "finale": "~/heat/boom.svg" }] }`. A hidden feature with no Settings control; the user guide is `docs/guide/{en,ja}/playful-media.md`.
- Paths are absolute (or a Windows drive letter), `~/`, or `./` for the directory MulmoTerminal was started in; anything else is dropped with a log line. GIF / APNG / WebP / PNG / AVIF / SVG up to 20 MB and MP4 / WebM up to 50 MB. A missing, oversized or unknown file is skipped with a log line naming it and the reason, and the others still work.
- A user file is used at every level with the built-in pictures' per-level opacity (now shared as `STAGE_OPACITY`) and their shake at level 4, scaled into the same box. An optional `finale` plays once at full strength. Videos are muted and loop, except a finale.
- The pick is the same per-session hash over the nine built-in pictures plus the user's files; `"builtIn": false` leaves the nine out. `playfulEffects: "off"` or a named built-in picture behaves exactly as before.
- `GET /api/playful-media` lists the playable files by index with an mtime version, and `/api/playful-media/:index` (and `/:index/finale`) serves them with our own type, `nosniff` and `sandbox`. The config is the allowlist; no request names a path.
- The launcher now passes the user's directory to the server as `--launch-dir` in argv, so `./` resolves against it. It is not passed in the environment, which would reach every PTY.
- The browser re-reads the list on every config load, so Reload config file reaches it.

### Duplicate-code alerts resolved by sharing the code (#3070, #3069)

- The three open `jscpd/duplicate-code` code-scanning alerts are fixed by sharing the code, not suppressing the alerts: `HeatBodyGradient.vue` for the body gradient `HeatKettle` and `HeatSumoWrestler` both drew, `RateLimitService` derived from `TokenRotationRuntime` rather than restating its members, and `watchWhileSubscribed()` shared by the document and mulmo-script watchers.
- The two heat pictures render identically, checked against the previous components over every theme, level and pose. The watchers' stop path, which no spec covered before, now has one.

### The git-status truncation spec no longer times out on Windows (#3072, #3071)

- The spec crossed the Files tree's entry cap by writing `MAX_GIT_STATUS_ENTRIES + 1` (2001) files and running `git status` over them, which timed out on Windows runners across several branches. `mountFilesGitStatusRoute` now takes the cap as an optional `maxStatusEntries` dep, defaulting to the constant, and the spec checks both sides of a small cap. Production behaviour is unchanged.

## mulmoterminal@10.7.2 — 2026-10-16

> **Setup guide:** [10.7.2 — End a worker and close its cell, and lighter worktrees on macOS](https://receptron.github.io/mulmoterminal/guide/en/v10.7.2.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.7.2.html))

### `POST /api/session/:id/close` ends a session and closes its cell (#3068, #3067)

- Another process that ended a session through `POST /api/session/:id/terminate` left the attached cell showing `[session ended]`: the route reaps the session before its process dies, so the exit was classified `gone` and sent with `ended: false`. An agent replacing its worker at each milestone left one dead cell per milestone.
- The new route marks the live entry (`closeRequested`) before the reap, so its exit is sent as `ended: true` and the cell closes under the same rule as `/exit` (#3051): a worktree cell, or one ended within about two seconds of starting, keeps its banner.
- `terminate` is unchanged for the cell, since a cell's own restart (#1918) and token switch (#2950) go through it and reconnect the same slot. Both routes now drop the unplaced mark, so a deliberately ended session is never adopted later by a grid (#3055).

### The managed worktree root is kept out of Time Machine and Spotlight on macOS (#3066, #3059)

- The first time a worktree is cut in a server process, `~/.mulmoterminal/worktrees` (or `$MULMOTERMINAL_HOME/worktrees`) gets a sticky `tmutil addexclusion` (no sudo, no `-p`) and a `.metadata_never_index` marker. One exclusion on the root covers every worktree created in it later; nothing is written inside a worktree, so `isDirty` is unaffected.
- On by default, with no setting. Undo with `tmutil removeexclusion ~/.mulmoterminal/worktrees`. The Time Machine effect was measured; the Spotlight marker's effect could not be observed.
- A relative `MULMOTERMINAL_HOME` now resolves the worktree root to an absolute path on first use, so the excluded root is the one git uses. A failure is logged, never thrown, and retried on the next worktree.

## mulmoterminal@10.7.1 — 2026-10-16

> **Setup guide:** [10.7.1 — Keep part of a subscription's week for yourself](https://receptron.github.io/mulmoterminal/guide/en/v10.7.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.7.1.html))

### A per-token weekly reserve for token rotation (#3065, #3064)

- `tokenRotation.tokens[].reserveWeeklyPercent` (optional, above 0 up to 99): rotation treats that subscription's week as spent at `min(98, 100 - reserve)` percent. No new session starts on it past that line (`blockedUntil`), a running session moves off it at the end of its turn (`nearLimit`, via the new pure `tokenNearLimit`), and its burn pace counts only the room above the reserve.
- The "every candidate is held out" fallback never picks a token down to its reserve. When every candidate is down to its own reserve, rotation assigns nothing and the spawn runs on the `/login` credential, the same outcome as when no token secret can be read.
- Any other value is dropped by the sanitizer and the entry kept; entries without the field behave as before.

## mulmoterminal@10.7.0 — 2026-10-16

> **Setup guide:** [10.7.0 — Copy a whole file, see which file is open, and reopen recent files](https://receptron.github.io/mulmoterminal/guide/en/v10.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.7.0.html))

### Copy the whole open file (#3060)

- A copy button in the Files header (right pane and full-screen `/files`) puts `CmEditor.getDoc()` on the clipboard — unsaved edits included — and shows the existing "Copied!" toast with the line count and first line. A mouse drag that starts in CodeMirror's line-number gutter copies the numbers, not the text (measured in Chromium), which is what was reported as newlines turning into tabs (#3058).
- No button where the page has no Clipboard API; a refused write shows no toast, and takes down an earlier success's toast.
- The `@` and copy buttons share one condition and live in `FilesEditorActions.vue`; the toast's timer is shared with the Preview code-block copy through `useCopiedNotice`.

### The open file stands out in the tree (#3061)

- The open row's mark never showed: the row's static `bg-transparent` won over the conditional `bg-hover` in the stylesheet. The open row now gets `bg-selected`, an accent stripe and `aria-current`. The same never-applied background was on `ToolbarPopover`'s open state and the active Settings tab, both fixed; `test/scripts/static-background-conflict.spec.ts` scans every `.vue` template for it.
- After the remembered pane is restored, the open row is brought into view when the remembered folders show it; a folder the reader closed stays closed (#2156). The front-tab following moved into `useFilesReveal`, with a per-startup epoch so a startup made stale by a re-root cannot switch following on in the new root.

### Recently opened files (#3062)

- A clock button in the Files header lists the files opened in this folder, newest first, the open one marked; picking one opens it. Kept per folder in `localStorage` (`files_recent`), capped per folder and in folders, re-read on every write and every open. A re-root does not record the old root's file under the new folder.
- Named "Recently opened" / 最近開いたファイル and kept distinct from History (#2574), which lists earlier versions of one file.
- The Files menus (History, Outline, Recently opened) and the finder's list and row ids are now per instance (`useId`), so with two panes mounted each trigger's `aria-controls` names its own list.

### Dependencies (#3063)

- `@google/genai` 2.30.0, `zod` 4.6.7, `light-my-request` 6.8.0, `vitest` 5.0.5.

## mulmoterminal@10.6.0 — 2026-10-15

> **Setup guide:** [10.6.0 — Codex and Copilot workers can be limited to some GUI tools](https://receptron.github.io/mulmoterminal/guide/en/v10.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.6.0.html))

### `guiGroups` for Codex and Copilot sessions (#3057)

- `POST /api/plugin/spawnBackgroundChat` accepts `guiGroups` for `codex` and `copilot` as well as `claude` (#3050), closing #3033. `spawnCodexPty` / `spawnCopilotPty` record the restriction, read it back on every spawn of the id, hand exactly those groups whatever the directory registered, and never claim the all-tools url. The MCP routes already enforced the record by session id for every agent. Antigravity / Grok / Cursor / Muse stay refused: their groups live in a file shared by every session in the directory.
- A Codex conversation is listed for resuming under its rollout id, a key the restriction was never recorded for. `inheritedGuiRestriction()` takes the narrowest restriction among the sessions holding that rollout, and the spawn records it under the new key.
- The Codex and Copilot cell handlers now wait for the restriction log before spawning, as the Claude handler does, so a resume right after a restart is no longer handed every tool.
- Not changed: a restricted Copilot session keeps `--allow-all-tools`, so Copilot's built-ins and the user's own MCP servers stay pre-approved, as for every Copilot session. The restriction log is read at boot only, so it is not shared live between two servers on one `~/.mulmoterminal` (an unsupported setup).

### Note missing from 10.5.0: a permanently overridden `HOME` (#3053)

- If MulmoTerminal always runs with `HOME` pointed away from the account's own home, the first start on 10.5.0 or later cannot reattach the pre-upgrade terminals: they stay on the shared `-L mulmoterminal` tmux server and their drop copies in `mulmoterminal-drops`. Conversations resume from disk. End the leftovers with `tmux -L mulmoterminal kill-server` — only when no server ever runs on the real home. No migration is possible: nothing in a session or a drop directory records which `HOME` made it.

## mulmoterminal@10.5.0 — 2026-10-15

> **Setup guide:** [10.5.0 — A cell closes when its agent ends, and Antigravity tells you when it is done](https://receptron.github.io/mulmoterminal/guide/en/v10.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.5.0.html))

### An agent cell closes itself when its session ends on its own (#3051)

- `/exit`, Ctrl+C or a crash used to leave the cell on the grid with `[session ended]`, so cells an agent opened with `spawnBackgroundChat` piled up (#3049). The cell now closes through its normal teardown, so it is in the palette's Reopen list and resumes its conversation.
- The `exit` frame alone does not mean the session ended: under tmux the pty is the client, and a client killed from outside leaves the agent running (#1496). `reportPtyExit` now decides `reap` / `keep` / `gone` **before** sending the frame, which carries `ended` (true only for `reap`), `lifetimeMs` and `reattached`. The claude spawner, the shared agent relay and launchers all go through it.
- Under tmux the exit code is the client's (an inner `exit 3` arrives as `0`), so a launch failure is told apart by lifetime: a pty that started the agent and ended inside `STARTUP_WINDOW_MS` keeps its banner. A reattached pty's lifetime is not the agent's, so it closes on any ended exit. A worktree cell keeps the banner (its close asks about the worktree). The rule is `shouldCloseEndedCell` in `common/endedCellClose.ts`.
- An exit is handled for the pty that exited, not for whatever holds its id now (`isCurrentPty`): a restart or explicit close can register a replacement under the same id first, and a stale exit used to be able to reap or forget it.
- README's WebSocket protocol table documents the new frame fields.

### An unplaced session that ended on its own is no longer adopted (#3056)

- A session spawned with no grid on screen stayed marked unplaced after its agent ended, so the next grid adopted it — resuming the ended conversation, or minting a new session with a new agent when there was no transcript (#3055). The exit now drops the mark whenever an open cell would have closed itself on it; a launch failure, a lost tmux client, a stale exit, a worktree session and a server restart keep it.

### Antigravity turn hooks: working dot and finished sound (#3038)

- An `agy` cell lights the working dot when a turn starts, and when it ends raises the attention mark, plays the sound and sends the "finished" push, through the existing `/api/hook` effect tables (#3034). A named hook `mulmoterminal` is merged into `<cwd>/.agents/hooks.json` beside the user's hooks, with the same symlink guard, `.git/info/exclude` entry and non-JSON safeguard as the other agy config files. There is still no "waiting for input" signal.

### A MulmoScript on the Canvas redraws on outside changes (#3040)

- While the Files pane's Canvas shows a MulmoScript, the server watches its file and sends an origin-less `scriptChanged` when an editor, git or an agent changes it; the plugin's view redraws (#3014). The host remembers the file's mtime / size / inode at each of the plugin's own writes, so those do not cause a redraw. Only files inside the workspace, a session cwd or a registered stories root are watched.

### Limit a `spawnBackgroundChat` Claude session to some GUI tool groups (#3050)

- `guiGroups` (claude only) is validated with `isToolGroup`; omitted keeps every tool, `[]` gives none. A malformed value, or `guiGroups` for another agent, refuses the request. The limit is recorded in `~/.mulmoterminal/gui-group-restrictions.jsonl` and holds across reattach, restart and resume; a restricted session never takes the all-tools url (#3033).

### Talking avatars: install guide and an `init` check (#3043)

- The MulmoCast guide (en/ja) has a "Talking avatars" section: writing `speechParams.speakers.<name>.avatar` and `avatarParams`, installing the optional `avatarscript` / `onnxruntime-node`, checking with `init`, and the first-run model download (#3042). `npx mulmoterminal@latest init` prints an avatar line, sharing `optionalPackagesLine` with the Remotion line.

### MulmoCast 2.23 and the MulmoScript plugin 5.5 (#3037, #3036)

- `mulmocast` ^2.23.0 and `@mulmoclaude/mulmoscript-plugin` ^5.5.0 (#3035): JingleScript 0.8 sound effects and `grandpiano` in `soundEffects`, `html_tailwind` beat previews with background, branding and scripts, and still images without ffmpeg.
- puppeteer / puppeteer-core / @puppeteer/browsers deduplicated to one copy in `yarn.lock`; the ffmpeg-missing startup warning now names only movies and beats that make or use one (#3036).

### A second server on another HOME gets its own tmux server and drop directory (#3053, #3054)

- A server started with `HOME` pointed elsewhere shared `-L mulmoterminal` and `$TMPDIR/mulmoterminal-drops` with the one on the real home, so at boot it could reap that server's idle sessions, apply its own tmux options to it, and prune its drop directories (#3039). Both names now carry `homeScopeSuffix()` — empty when `HOME` is the account's own home, so the normal case needs no migration. #3054 corrects the isolation note in `tmux.ts`.

### The clone update notice says to install, build and restart (#3045)

- `gitUpdateNotice` now says `git pull origin <branch> && yarn install && yarn build` with "(restart after updating)" before `run: `, so the badge copies only the commands (#3044). README's clone update steps match.

### Docs, dependencies and CI

- Ten search-answer pages under `docs/answers/` (#3052).
- Wording fixes left from the #3043 / #3047 reviews (#3048) and the remaining "right pane only beside an enlarged cell" comments (#3041).
- Dependency update (#3032). CI caches puppeteer's Chrome on ubuntu / macOS test jobs (#3031) and on every Windows shard (#3047).

## mulmoterminal@10.4.0 — 2026-10-13

> **Setup guide:** [10.4.0 — Panes beside the tiled grid, and files outside the cell open in a tab](https://receptron.github.io/mulmoterminal/guide/en/v10.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.4.0.html))

### The right pane opens beside the tiled grid (#3029)

- A tile's History / Tools menus, *Browse files in the app*, the command palette's pane entries and the `pane-*` keys now open the pane to the right of the tiled grid instead of enlarging the cell (#3027). The menu no longer greys panes out with "Enlarge the cell to open this beside it"; the `cellMenu.enlargeFirst` string is gone from all five locales.
- The pane stays on the tile whose menu opened it (`tiledPaneUid`); focus moving across tiles does not move it. The re-root watcher now takes `paneTargetUid` (the enlarged cell, else that tile), so the Files pane's save-then-re-root path is still the only one, and a pane survives zoom ↔ tiled as the same instance.
- Contents and triggers are split: what the pane shows (session, directory, agent, where text is typed, Canvas / Collections availability) reads `paneCellUid`; what opens the pane by itself (a drawing, a question, `showInPane`, the check card) still reads the enlarged cell only.
- No full width beside the tiles; the pane hides, still mounted and still rooted, while its tile is on another page. A terminal path click goes to the pane on the tiled grid when the Files pane is already up there and the directory matches.
- The pane-width re-clamp now applies to every pane, not only Files, and measures the stage on the tiled grid.
- README, the guide (basics, config, features, header, glossary) and comments describe the pane beside the tiled grid; `docs/grid-view-modes.md` has a section on the pane in each mode.

### A clicked file outside the cell opens in a tab through a one-file grant (#3028)

- Clicking a terminal path to a video, image, PDF, audio file or HTML page outside the cell's directory used to open a tab showing `{"error":"cwd is not an active session directory"}` (#3024). `POST /api/files/grant` now mints `/api/files/granted/<token>/<name>`, which serves only that one file (any other name under the token is a 404). Grants are in memory until the server restarts.
- Media is served through the raw route's own code (Range included) and HTML under the preview CSP. The client opens a blank tab synchronously so popup blockers allow it, then navigates it, or writes why it could not.
- Markdown, JSON, tables and source outside the cell, and every file inside it, open as before.

### Closing a checklist tells the agent (#3026)

- Closing a `requestCheck` card with its close button types `Check "<title>" was closed without answers.` into the terminal, so an agent told to wait for the results is not left waiting (#3025). The card closes even when the terminal cannot be typed into. `requestCheck`'s prompt says what the line means.

## mulmoterminal@10.3.0 — 2026-10-12

> **Setup guide:** [10.3.0 — The agent shows you files and asks you to check its work](https://receptron.github.io/mulmoterminal/guide/en/v10.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.3.0.html))

### MCP tools that drive the right pane: showInPane and requestCheck (#3023)

- Two host tools in the `render` group act on the right pane of the calling session's cell (#3022). `showInPane` opens a file in the Files pane as editor / preview / canvas / split, or at a line. `requestCheck` puts a checklist card over the enlarged cell; each item can open a file, the human marks it OK / NG with a note, and Send types a one-line summary into the terminal as the next user message. The tools' own `prompt` text tells agents when to use them and not to wait for the answer.
- Server: `server/routes/pane-tool-routes.ts` takes the session from the MCP broker's header, contains every path in the session's directory, and publishes on a new `pane-command` channel. The open check is kept per session (`GET /api/pane/check/:sessionId`, `POST …/close`) so a reload or reconnect brings the card back.
- Browser: a command for a cell that is not enlarged waits until it is; with nothing enlarged, the cell is enlarged. A show that waits on a save does not take the zoom back from a cell the user moved to, and a newer show wins. The summary is one line with control characters removed.
- New living guide page: [The agent drives your right pane](https://receptron.github.io/mulmoterminal/guide/en/pane-tools.html).

## mulmoterminal@10.2.0 — 2026-10-12

> **Setup guide:** [10.2.0 — Maths in the full-screen preview, ShapeScript and the editor beside the Canvas view](https://receptron.github.io/mulmoterminal/guide/en/v10.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.2.0.html))

### Maths in the full-screen preview, typeset on the server (#3021)

- The full-screen `/files` Markdown preview now draws `$…$` and `$$…$$` (#3017); it used to leave them as code. `server/files/previewMath.ts` uses the markdown plugin's own `mathExtension` tokenizers (the same delimiter rules as the Canvas) and typesets to SVG with `mathjax-full`, loaded on the first document with a `$`. Both the embedded and the plain (new-tab) document get it; the sandbox and CSP are unchanged.
- No DOMPurify on the server, so MathJax's tree is filtered by permitted lists before serialisation (`server/files/mathAttributes.ts`): only the elements MathJax builds formulas from (SVG `<title>`, which holds unescaped error text, is dropped) and only the attributes it writes, each in the value shape it gives them. The TeX `html` and `action` packages are left out. A parse5 test checks what an HTML parser builds from attack inputs.
- `mathjax-full` is now a direct dependency; `parse5` a dev dependency. `docs/file-surfaces.md` updated.

### The editor beside the Canvas view (#3020)

- For a Markdown file, the side-by-side button puts the editor beside the Files pane's Canvas view as well as beside Preview (#3015); the Canvas button chooses the right half. What is on screen is decided by one pure `viewLayout()` (`src/components/filesViewLayout.ts`) that every "is the editor showing" condition reads; the old conditions were run against it over all eight switch combinations.

### ShapeScript files open in the Canvas view (#3019)

- `.shape` files now open in the Files pane's Canvas view (#3016); the View loads the model itself through its existing dispatch.

## mulmoterminal@10.1.0 — 2026-10-12

> **Setup guide:** [10.1.0 — Switch a file to the Canvas view inside the Files pane](https://receptron.github.io/mulmoterminal/guide/en/v10.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.1.0.html))

### The Files pane shows the open file in the Canvas view, with the tree kept beside it (#3009)

- The Files pane's **Canvas** button and the row menu's **Open in the Canvas** used to swap the right pane from Files to the session's Canvas, so closing the Canvas closed the tree too (#3008). They now switch the open file to the Canvas's plugin view inside the pane; pressing **Canvas** again goes back to the editor.
- One file's card is built in memory (`buildCanvasCard`) and drawn with the same plugin view the Canvas uses (`FilesCanvasView.vue`); nothing is written to the session's Canvas. Markdown, HTML and MulmoScript files can be shown this way.
- The buffer is saved in place first (`savedInPlace`, as Preview does): a save that loses to another writer keeps the conflict banner up and the switch does not happen.
- Right pane only (`canvasTarget`): the full-screen `/files` view keeps Preview, for the containment reasons in `docs/file-surfaces.md`.
- While the Canvas view is up, the editor-only controls are hidden and the insert-selection key inserts the file alone, as in Preview. A re-root forgets which files were in the Canvas view.
- Removed: the swap path (`open-in-canvas`, `TerminalGrid.openFileInCanvas`). The session Canvas still opens from agent drawings, the cell's Canvas button and the Mulmo menu.

### A terminal path with a line leaves the Canvas view for the editor (#3012)

- `design.md:42` on a file that is in the Canvas view now opens it on the editor at that line, as a located open already turns a Preview back to Edit (#3010). A click with no line keeps the Canvas view. The request, not the landing, exits the Canvas view: a located open that is declined or superseded still leaves the file on its editor next time.

### The Canvas view is remembered across reopening the pane and a reload (#3013)

- `FilesTabState.showCanvas` is written by the pane's snapshot and read back on restore, the way `showPreview` is (#3011). The store whitelists it (anything but `true` reads as absent), so earlier entries read as the editor.
- Only a surface with a Canvas view acts on it, checked on every read. An open that gets in before the remembered tabs are put back (#1979) comes up as text, and no remembered Canvas view is restored that time.

### Cmd/Ctrl+click on a terminal path opens a new Files tab (#3007)

- With **Cmd** (macOS) or **Ctrl** (Windows / Linux) held, a path clicked in terminal output opens in a new tab of the Files pane instead of replacing the front tab (#3005). A plain click is unchanged. `newTab` is a required parameter along the whole chain, so dropping it is a type error.

### Docs

- The 10.0.0 setup guide gained a screenshot of the phone listing a directory's past sessions (#3006).

## mulmoterminal@10.0.0 — 2026-10-11

> **Setup guide:** [10.0.0 — Read a directory's past sessions from the phone](https://receptron.github.io/mulmoterminal/guide/en/v10.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v10.0.0.html))

### The phone lists a directory's past sessions and reads their conversation (#3001)

- Two remote-host commands. `listPastSessions` (`sessionId`) answers every hosted agent's past sessions for the directory of an open session, merged newest first and capped: `{ cwd, sessions: { id, title, mtime, agent, readable, account? }[] }`. `getPastTranscript` (`sessionId`, `pastSessionId`, `before?`) answers one `TranscriptPage` through the existing `sessionTranscriptPage`, so a long conversation is read newest first and walked back with the opaque cursor (#2999).
- Containment: the phone names an open session, never a path; that session must exist here (a live pty or an exact tmux name), and its directory comes from the host. A page is read only for an id that directory's own list holds (`server/session/list/past-transcript-gate.ts`), because codex locates a rollout by id alone. Agents with no transcript reader (antigravity, grok, muse) are listed with `readable: false` and answered `not-supported` without opening anything.
- One agent's broken store does not empty the list; antigravity rows fold in conversations another process added since hydration. Wire shapes are in `docs/remote-host-protocol.md`; the phone screen is receptron/mulmoserver#353.

### A copy button on every code block in rendered markdown (#3000)

- The conversation pane, the wiki browser, skills, What's new, release notes and blueprints put a copy button on each code block, copying the block's source exactly as written (#2998). `src/appMarked.ts` is an app-owned `Marked` carrying `@mulmoclaude/markdown-utils`' `rawHtmlPolicyExtension` and `codeCopyExtension` — the same button, wording and nonce check as MulmoClaude. The permitted-markup list admits the button's markers; `[[link]]` spans in the wiki keep their class. Labels in five locales.

### A Preview code block copies in one press, with a notice (#3004)

- The Files pane Preview's copy button copies at once and shows a short notice with the line count and first line (#3003). The text still comes from the file (`/api/files/browse/code-block`). The dialog from #2615 opens only when a one-press copy is not possible: invisible characters (written out as `<U+…>`), no Clipboard API, a refused write, or a block that is gone. `writeClipboardLater` starts the write before the fetch as a `ClipboardItem` holding the pending text, falling back to `writeText`.

### Canvas copy buttons copy (#3002)

- `@mulmoclaude/markdown-utils` 3.0.1 -> 3.0.2. The canvas mounts plugin views in a shadow root, where 3.0.1's document-level handler saw the retargeted host and copied nothing; 3.0.2 reads `event.composedPath()`. Deduplicated so the markdown plugin and core do not keep nested 3.0.1 copies.

### An at-limit subscription says so; the `/login` gauge is named (#2997)

- An account or rotation token whose probe stalled at the usage limit read `n/a`, like "not measured"; it now reads `at limit` in the warning colour, and the hover adds when its windows were last due to reset (from `lastLimits`). The default login is labelled `/login` when named logins of the same agent share the row (#2995). Guides updated.

### Audio and video opened by path play (#2993)

- `/api/files/raw` served media under the same sandbox CSP as other files, which stopped playback. Audio and video are now served without it, like PDFs; every other type stays sandboxed.

### JingleScript scores carry an author and a copyright (#2996)

- `@gui-chat-plugin/jinglescript` and `jinglescript` ^0.6.0 -> ^0.7.0. 0.7.0 adds optional `author` and `copyright` to a score, next to `title`; all three are written into the rendered audio's tags (WAV, MP3, OGG — including the player's embedded audio) and, for the copyright, the MIDI file. The tool tells the model to fill them only with what the user gives. No host changes: the tool and its player view come from the plugin.

## mulmoterminal@9.9.0 — 2026-10-10

> **Setup guide:** [9.9.0 — Mermaid diagrams in the Files preview](https://receptron.github.io/mulmoterminal/guide/en/v9.9.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.9.0.html))

### Mermaid fences are drawn as diagrams in the Files pane's Preview (#2994)

- A ` ```mermaid ` fence in a Markdown file's Preview (and the side-by-side view) is drawn as a diagram, in the app's theme. The numbered code block stays under it, folded in a **Diagram source** disclosure, so the copy button and the pane's block numbering are untouched; a fence mermaid cannot parse keeps its block open with the error above it (#2991).
- The Preview's sandbox is unchanged. The server serves mermaid's own ESM build from the installed package under `/api/files/mermaid/<version>/…` (`server/files/mermaidAssets.ts`: an allowlist of the entry and its chunk directory, the CORS header an opaque-origin module fetch needs, immutable caching keyed by the version in the URL), and a Preview document that drew at least one fence ends with a nonce'd `<script type="module">` that imports it and draws each placeholder (`server/files/previewMermaid.ts`). The script draws nothing until the document has a width: the pane loads the Markdown frame while the editor is up, and a document with no layout measures text as zero-size, on which mermaid draws an empty diagram or throws.
- The plain `…/md` document a new tab opens runs no script, so there the fence stays a code block.
- The disclosure's label comes from the host in the app's language (`previewCodeCopy.diagramSource`, every locale), through the same message that names the copy buttons.
- The docs said the Preview's CSP blocks a dynamic import; measured in Chromium and WebKit, an import made by a nonce'd script inherits the nonce, and what blocked it was CORS from the opaque origin. `CLAUDE.md` and `docs/file-surfaces.md` now say so.

### Bracketed paste is restored after a reload; only the latest tmux is supported (#2990)

- A program that turns bracketed paste (mode 2004) on once at startup lost it from the browser after a reload or reconnect once the replay's bounded tail no longer began at that sequence, so a multi-line paste reached the program as bare CRs. The modes read back from tmux ahead of the replay now include `bracket_paste_flag` (`TERMINAL_MODE_FLAGS` in `server/infra/process/tmux.ts`). The variable exists from tmux 3.7 and an older tmux renders it empty, which reads as off: only the latest tmux release is supported (3.8 as of 2026-10-10), and the README, the getting-started pages, `docs/facts.json` and the bug-report skill now say so.

## mulmoterminal@9.8.0 — 2026-10-10

> **Setup guide:** [9.8.0 — A help desk, and Ctrl+B reaches your agent](https://receptron.github.io/mulmoterminal/guide/en/v9.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.8.0.html))

### tmux prefix key setting; Ctrl+B reaches the agent (#2981)

- New `tmuxPrefix` setting (`"none"` by default, `"C-b"`, or a control key such as `"C-]"`) for the dedicated tmux server's prefix. The tmux default `C-b` swallowed the first Ctrl+B in a cell and read the next key as a tmux command, which collides with "one character left" in readline, Claude Code's input and the macOS text system. Nothing here uses the prefix, so it is off by default. The lines (`set -g prefix …`, `unbind-key C-b`, `bind-key … send-prefix`) go in `tmux.conf` and are also run on a tmux server that outlived the process, both at boot and when the setting is saved (`common/tmuxPrefix.ts`, `setTmuxPrefix` in `server/infra/process/tmux.ts`). Settings → Terminal keys has a picker. Someone who attaches with tmux and wants `Ctrl+B d` sets `"C-b"`.

### A help desk you can ask about MulmoTerminal (#2984)

- A bundled skill, `mulmoterminal-help`, answers questions about the app — what it can do, how a feature or a part of the screen works, how to set something up, what is new in the running version and in the latest one — from the shipped guide, changelog, source and the running server, never from memory, naming where each fact was checked. It hands "it is broken" to `mulmoterminal-bug-report` and "change it for me" to `mulmoterminal-config`.
- A **help** icon in the toolbar, next to the gear, opens it in one press; Settings → Help has the same button under its guide links. Both start a terminal in the workspace, and neither asks first, since the skill edits nothing (`src/components/helpChat.ts`). `SkillLaunchButton` takes a `hint` for the same reason: its shared sentence promises config edits.
- `GET /api/help/sources` tells the skill where the running install keeps its docs and source (`server/help/`), so it reads the version that is actually running rather than a path it guessed.
- The npm package now ships every guide page (`docs/guide/{en,ja}/*.md`, not only the dated release pages), `docs/ChangeLog.md` and `docs/facts.json`, so the skill works offline and version-exact.

### Session width and the Files pane header

- [#2989](https://github.com/receptron/mulmoterminal/pull/2989) — a session started from the header while the Files pane was open came up at the width the terminal had beside the pane: the browser's first `resize`, sent the instant the socket opened, was dropped because the early-frame buffer was only attached after the admission's awaits. The buffer now starts when the socket is accepted (`acceptTerminalConnection` in `server/routes/ws-accept.ts`, first thing every connection handler does) and is handed down to the admission, which discards it on a refusal. `/ws/run` had the same gap. Closes #2986.
- [#2988](https://github.com/receptron/mulmoterminal/pull/2988) — the Files pane header is one flex row that could not wrap, so with a Markdown file open its last buttons, Close among them, sat past the pane's edge at a narrow split. It now wraps (`flex-wrap`, `justify-end`); nothing is hidden or reordered. Closes #2983.

## mulmoterminal@9.7.0 — 2026-10-10

> **Setup guide:** [9.7.0 — See when a token at its limit resets, and JingleScript reads scores from files](https://receptron.github.io/mulmoterminal/guide/en/v9.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.7.0.html))

### Token usage: when an at-limit token resets (#2976)

- [#2977](https://github.com/receptron/mulmoterminal/pull/2977) — a token held out at its usage limit used to read only "At its usage limit — skipped until it resets". The row now adds, per window (5h / weekly), the reset time that window last reported, if still ahead, in the interface language and labelled as last read. Both windows are listed because the probe cannot say which one blocked. The server sends the windows as last read (`lastLimits`) only while the current ones are too old to vouch for; the toolbar gauge and the default login are unchanged.

### JingleScript reads a score from a file

- `@gui-chat-plugin/jinglescript` and `jinglescript` ^0.4.0 -> ^0.6.0. 0.5.0 adds MIDI export (a "Download MIDI" link in the player); 0.6.0 lets `checkScore` / `renderScore` take `path`, a `.json` score file, instead of the score inline, so a long score need not travel in every tool call. The plugin reads that file through the host's `files.byPath`, so this host now hands `manageJingleScript` a `.json`-scoped one (`jingleScriptByPath`, `server/backends/files/openPath.ts`) and lists the tool in `PRESENT_PATH_EXTENSIONS`, so a relative `path` names the file in the session's own directory, as presentDocument's does. Without the binding the plugin refuses `path` and asks for the score inline.

### mulmocast 2.19.0

- `mulmocast` and `@mulmocast/types` ^2.17.0 -> ^2.19.0. 2.18.0 makes `gemini-omni-1.1-flash` the default Gemini API video model (the Veo 3.1 previews shut down on 2026-10-22; a script that names one gets an error pointing at the replacement) and adds an opt-in strict network mode for the HTML renderers and PDF. 2.19.0 adds `beat.soundEffects` (sound effects at a chosen time inside a beat), lets a sound effect's source be a JingleScript score (`{ "kind": "jinglescript", "score": … }`, which is why mulmocast now peer-requires `jinglescript ^0.6.0`, the version above), and moves to avatarscript 0.4.0. Nothing in this repo names a Veo preview model.

### Dependencies and guide upkeep

- [#2978](https://github.com/receptron/mulmoterminal/pull/2978), [#2980](https://github.com/receptron/mulmoterminal/pull/2980) — package updates, including the JingleScript plugin and library.
- [#2982](https://github.com/receptron/mulmoterminal/pull/2982) — `material-symbols` ^0.47.6 -> ^0.48.0 (the icon font); the stylesheet import and class name are unchanged.
- [#2965](https://github.com/receptron/mulmoterminal/pull/2965), [#2967](https://github.com/receptron/mulmoterminal/pull/2967), [#2969](https://github.com/receptron/mulmoterminal/pull/2969), [#2971](https://github.com/receptron/mulmoterminal/pull/2971), [#2972](https://github.com/receptron/mulmoterminal/pull/2972), [#2973](https://github.com/receptron/mulmoterminal/pull/2973), [#2974](https://github.com/receptron/mulmoterminal/pull/2974) — the guide: a 9.6.0 screenshot, a new opening that says what MulmoTerminal is, old 4.x notes dropped from the English top, every page in the reading list, pages brought in line with the code (agent lists, notification kinds, Settings, worktree limit), the Japanese shared-apps page filled out, and a table row that showed literal `**`.

## mulmoterminal@9.6.0 — 2026-10-09

> **Setup guide:** [9.6.0 — Move a session to another subscription from its header, and JingleScript](https://receptron.github.io/mulmoterminal/guide/en/v9.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.6.0.html))

### Switch a rotated cell's subscription from its account mark (#2950)

- [#2951](https://github.com/receptron/mulmoterminal/pull/2951) — with token rotation on, the cell header's account mark opens a list of the `tokenRotation` tokens (plus `/login` when `includeDefaultLogin` is on); picking one restarts the session on it, on the same conversation. `POST /api/session/:id/switch-token` validates the pick (`server/session/switch-token.ts`), pins it for the session's next spawn (`token-switch-pins.ts`, single-use, 60 s expiry, moved to the new id when a transcript-less session is handed one on reconnect), then ends the session as the close button does and answers `ended`; the client reconnects only when it is true. Only sessions rotation placed can be moved, the route refuses the rest before pinning or killing, and `credential` frames now carry the token id. The terminal's "moved off" line is not printed when the id changes.
- [#2955](https://github.com/receptron/mulmoterminal/pull/2955) — each entry shows what is left of the weekly window (amber at or under a tenth, "At its limit" when out, nothing when not measured). The figures are `tokenUsageRows`' over the toolbar gauge's readings; the `/login` entry joins the gauge's own default-login reading locally. The cell only reads `useRateLimits().snapshot` and starts no probe.
- [#2960](https://github.com/receptron/mulmoterminal/pull/2960) — under it, the time until that window resets, from the same row and the existing `resetsIn` wording.
- [#2964](https://github.com/receptron/mulmoterminal/pull/2964) — `resetsIn` reads days, hours and minutes from a day up (`2d 4h 10m`), with a `resetsInDays` key in the five tip dictionaries. The one function feeds the toolbar gauge hover, the Token usage screen and the menu, so all three change together.

### The account mark survives a reload (#2948)

- [#2949](https://github.com/receptron/mulmoterminal/pull/2949) — the `credential` frame that fills the mark was only sent from `spawnClaudePty`; a same-process reattach (a reload, a remounted cell) went through `reattachPty` and never sent it, so the name stayed blank. The frame is now a pure function of the rotation config and the session's token (`credential-frame.ts`), sent by `credential-announce.ts` on both paths. Behaviour of the spawn path is unchanged, checked by running the old inline code against the new function over generated inputs. The claude start-failure message moved into `ws-endpoint-guard.ts` to make room under `ws-routes.ts`'s file-size limit.

### JingleScript GUI plugin

- [#2957](https://github.com/receptron/mulmoterminal/pull/2957) — registers `@gui-chat-plugin/jinglescript` (and the `jinglescript` library it needs): one tool, `manageJingleScript`, with `getGuide`, `getSchema`, `listInstruments`, `getInstrument`, `checkScore` and `renderScore`. A successful `renderScore` opens a player in the Canvas with the waveform, beat grid, labelled cues, a lane of notes per track and a download link; the other actions answer in text.

### Server folders grouped

- [#2945](https://github.com/receptron/mulmoterminal/pull/2945), [#2947](https://github.com/receptron/mulmoterminal/pull/2947), [#2953](https://github.com/receptron/mulmoterminal/pull/2953), [#2958](https://github.com/receptron/mulmoterminal/pull/2958), [#2962](https://github.com/receptron/mulmoterminal/pull/2962) — `server/agents`, `server/config`, `server/backends`, `server/session` and `server/infra` each went from one flat directory to per-agent or per-concern subdirectories, one PR per directory, with the specs under `test/server/` mirroring the split. Files moved with `git mv` and were not renamed or edited; only import specifiers and path mentions (comments, README, CLAUDE.md, docs, the eslint exemption list) changed. No behaviour change intended.

## mulmoterminal@9.5.0 — 2026-10-08

> **Setup guide:** [9.5.0 — A UFO joins the heat pictures, and two quiet fixes](https://receptron.github.io/mulmoterminal/guide/en/v9.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.5.0.html))

### A UFO for the heat pictures (#2937)

- [#2939](https://github.com/receptron/mulmoterminal/pull/2939) — `playfulEffects` has a ninth picture, `ufo`. It hovers and bobs at the low levels, beams down and rocks harder as the load climbs, runs its rim lights red at the top, and shoots off into the sky as the finale. It is a new `HEAT_PATTERNS` entry and one figure component, with no new setting: `"random"` can now pick it, and `"playfulEffects": "ufo"` uses it everywhere. Because `"random"` chooses by hash modulo the list length, some sessions get a different picture than before.

### Usage probe no longer switches fullscreen off (#2936)

- [#2940](https://github.com/receptron/mulmoterminal/pull/2940) — the hidden session that reads the usage gauge is killed seconds after it answers, which Claude Code's fullscreen renderer counts as a failed start; two of those on one Claude Code version write `fullscreenAutoDisabled` into that login's `.claude.json`, and every cell then falls back to the inline renderer even with `"tui": "fullscreen"`. Both probe starts (the default login, and accounts and rotation tokens) now set `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`, so they stay out of that count. A spec drives both starts and asserts what reaches the spawn. Cells are unchanged. A flag already written to `.claude.json` is not cleared by this. The hidden translation worker has the same early exit through the cell path and is left for a separate issue.

### A hung git no longer holds every later read (#2935)

- [#2942](https://github.com/receptron/mulmoterminal/pull/2942) — `git()` and `spawnCollect()` passed Node's `timeout` to `spawn`, which signals only the direct child, and waited for `close`, which waits for every holder of the output pipes. A grandchild that inherited them (git-lfs under a killed `git status`) kept the call pending, and with coalesced status reads every later read for that worktree joined it. Both now go through `server/git/runTool`: the child leads its own process group on POSIX and the whole group gets SIGTERM and then SIGKILL at the deadline (`taskkill /T /F` on Windows), and a short drain after exit bounds the wait for `close`. Intended differences: with the stdout cap `git()` returns `code: null`, and `spawnCollect()` given an argument `spawn` refuses resolves `ok: false` instead of rejecting. Partially addresses #2935; the other call sites of the same shape are tracked in #2941.

### Docs

- [#2934](https://github.com/receptron/mulmoterminal/pull/2934) — the token-rotation guide opens with restarting the agent at a usage limit and has a Token usage section; the v9.2.0 page points at it.
- [#2938](https://github.com/receptron/mulmoterminal/pull/2938) — the Token usage screen is described as listing rotation tokens only, not the `/login` account.

## mulmoterminal@9.4.0 — 2026-10-08

> **Setup guide:** [9.4.0 — Confetti, from a key, a merge or Settings](https://receptron.github.io/mulmoterminal/guide/en/v9.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.4.0.html))

### Confetti gets a Settings box (#2932)

- [#2933](https://github.com/receptron/mulmoterminal/pull/2933) — Settings → Theme has a Confetti box: a tick for each of the five styles (the last one stays ticked, since an empty list is read back as every style), a tick for each event that sets one off by itself (a watched PR merged, an agent turn finished, a Run command ended without an error), and a Try it button. Ticks save as they are clicked and go back when the server refuses. Labels in all five languages; the config skill and the English and Japanese config guide point at the box.

### Docs

- [#2931](https://github.com/receptron/mulmoterminal/pull/2931) — the feature list names the confetti action.

## mulmoterminal@9.3.0 — 2026-10-08

> **Setup guide:** [9.3.0 — Cells opened together are spread across your subscriptions](https://receptron.github.io/mulmoterminal/guide/en/v9.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.3.0.html))

### Token rotation spreads sessions instead of piling them up (#2926)

- [#2927](https://github.com/receptron/mulmoterminal/pull/2927) — token rotation sent every new session to one subscription: the choice took the single highest burn pace, and since usage readings only move when a probe runs, every session opened in between made the same choice. The rank is now the burn pace divided by one plus the sessions running on that token now (ties go to the less busy, then config order), and the count changes the moment a session is assigned, so cells opened together spread; an urgent window still gets the first sessions. A session counts as running while this server holds its claude process.

### Dependencies

- [#2930](https://github.com/receptron/mulmoterminal/pull/2930) — `mulmocast` and `@mulmocast/types` 2.17, `@mulmoclaude/core` 5.11.1, `@mulmoclaude/markdown-plugin` 5.2, `vue-router` 5.4, `vite` 8.3.3 and `knip` 6.40.

## mulmoterminal@9.2.0 — 2026-10-07

> **Setup guide:** [9.2.0 — Several Claude subscriptions, used evenly, picked for you](https://receptron.github.io/mulmoterminal/guide/en/v9.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.2.0.html))

### Token rotation (beta): several Claude subscriptions behind one home (#2919)

- [#2920](https://github.com/receptron/mulmoterminal/pull/2920) — a `tokenRotation` config key lists several subscriptions' tokens by where each is kept (a macOS keychain item, or a `chmod 600` file — anything readable by others is refused), never the value. Each new plain Claude process on the default home starts on the subscription whose 7-day window has the most room per hour until its reset; the token travels as `CLAUDE_CODE_OAUTH_TOKEN` in the 0600 `--settings` file (never argv or the child's env, the usage probe included), with `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` unset. Conversations stay in one home, so any session resumes on any subscription. Each token gets its own usage probe and gauge; `token-sessions.jsonl` records which token each process runs on, and a reattach keeps the token its process started with. Provider, custom-agent and account cells are never rotated. Measured first on real subscriptions (Claude Code 2.1.284): the token outranks the `/login` credential, reports its own windows, and a conversation resumed on another token continues.
- [#2921](https://github.com/receptron/mulmoterminal/pull/2921) — `StopFailure` is registered; a `rate_limit` from a rotated session holds its token out and, when another is free, ends the process with the cell's socket detached and closes it bare, so the cell reconnects on its own id and resumes the conversation on the next choice, printing one line naming both subscriptions. The prompt that hit the limit is not re-sent. `StopFailure` also clears the working dot, which no `Stop` does on a failed turn.
- [#2922](https://github.com/receptron/mulmoterminal/pull/2922) — 98% is the switch line: a week at it is not chosen, and a session that ends a turn on a subscription at it moves then. A probe whose screen shows Claude Code's own limit message reads as `usage-limit` and holds that token out. A cell's header names its subscription (a `credential` frame after the spawn; the address in its hover), the gauge's hover names each token's address, and More features → Token usage lists each subscription's 5h / weekly room (only while rotation is on). Setup guide in English and Japanese.

### Docs

- [#2923](https://github.com/receptron/mulmoterminal/pull/2923) — the token rotation design note names the 98% switch line as the 7-day ceiling.

## mulmoterminal@9.1.0 — 2026-10-07

> **Setup guide:** [9.1.0 — Your agent writes Remotion scenes itself, and a terminal's files are one tap away on the phone](https://receptron.github.io/mulmoterminal/guide/en/v9.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.1.0.html))

### MulmoCast: the agent can write a remotion scene's component itself (receptron/mulmoclaude#3396)

- [#2918](https://github.com/receptron/mulmoterminal/pull/2918) — `@mulmoclaude/mulmoscript-plugin` 5.3.0: the tool description offers the remotion beat's `code` form next to `prompt` (the agent writes the finished component, mulmocast renders it as is) and carries mulmocast's `REMOTION_COMPONENT_GUIDE`. Checked by assembling the text this host hands the agent (`describeTool`): it holds the `code` form and the guide, with no unreplaced `{{promptFilesDir}}`; with no prompt-files binding here the full text is injected. `mulmocast` / `@mulmocast/types` 2.15.0 (the first with `mulmocast/remotion/guide`) and `@mulmoclaude/core` 5.11.0 move with it — core 5.11's prompt split does not change this host's own `manageCollection` text. The MulmoCast videos guide now says to just ask the agent to write a scene.

### Phone: open a terminal's shared files from the terminal (#2915)

- [#2916](https://github.com/receptron/mulmoterminal/pull/2916) — `getTerminalScreen` gains `mobileFilesProject`, the opaque id of the project the session works in, so the phone's terminal page can link straight to that project's shared files. It is the deepest project (the workspace or a registered directory) containing the session's directory, and only when that project itself declares `mobileFiles`: a sub-project that shares nothing does not fall back to the enclosing workspace's files. Only the id travels, never a path, and the key is omitted when there is nothing to link. The phone side is receptron/mulmoserver#346 (the folder button on the terminal page, and the files icon moved beside Issues) and #348 (the way back to the terminal).

### Docs

- [#2917](https://github.com/receptron/mulmoterminal/pull/2917) — the ChangeLog entry for #2916, kept under Unreleased until this release.

## mulmoterminal@9.0.0 — 2026-10-07

> **Setup guide:** [9.0.0 — Remotion scenes in MulmoCast videos, choosing files for your phone, and movies that no longer "fail" after a minute](https://receptron.github.io/mulmoterminal/guide/en/v9.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v9.0.0.html))

### MulmoCast: Remotion scenes (#2904)

- [#2906](https://github.com/receptron/mulmoterminal/pull/2906) — mulmocast 2.13.0's `remotion` beat (`claude -p` writes each scene as a Remotion component) needs optional packages this app does not install. A new guide page, `docs/guide/{en,ja}/mulmocast.md`, says to install them into `~/node_modules` — an npx entry is replaced every release, and Node finds a parent folder's `node_modules` from any of them (verified with a real render from an npx copy of mulmocast). `npx mulmoterminal@latest init` gains a line, checked from mulmocast's own location: `✓ remotion`, or `○ optional` with what is missing and a link to the guide. A package that hides its `package.json` behind `exports` counts as installed; a malformed one does not. README requirements gain an Optional row.
- [#2907](https://github.com/receptron/mulmoterminal/pull/2907) — `@mulmoclaude/mulmoscript-plugin` 5.1.0, whose tool description tells agents about `remotion` beats (only when the user asks, slow and costly, not with `moviePrompt`, `remotionParams.brief`), and `@mulmoclaude/core` 5.10.1, which that plugin declares. Core 5.10's opt-in prompt split needs no wiring here.
- [#2912](https://github.com/receptron/mulmoterminal/pull/2912) — mulmocast 2.14.0: a `remotion` beat can take a finished component as `code` (rendered as is, without `claude -p`), and `mulmocast/remotion` exports the package list. The `init` check now reads that list from the mulmocast it would render with, instead of a copy pinned by a spec to an internal file; its stricter resolve rule stays.
- [#2914](https://github.com/receptron/mulmoterminal/pull/2914) — the guide documents `code` (`kind: "path"` relative to the script, or `"text"`; one self-contained file; no review or repair) and corrects the browser download: Remotion keeps its headless Chrome in the `node_modules/.remotion` of the folder the server runs from — MulmoTerminal's install folder — so the first render after each update downloads it again (#2909). Both checked: Remotion's `getDownloadsCacheDir` and three renders, and a `code` beat rendered with a `claude` on PATH that was never called.

### MulmoCast: a long movie no longer shows a false failure (#2908)

- [#2910](https://github.com/receptron/mulmoterminal/pull/2910) — every plugin dispatch was bounded at a minute (`SLOW_COMMAND_TIMEOUT_MS`), and mulmoscript's `generateMovie` answers only when the render is done, so a longer movie was aborted in the browser and shown as "Movie generation failed: signal is aborted without reason" while the server finished it. Plugin dispatch now has its own deadline, `PLUGIN_DISPATCH_TIMEOUT_MS` (an hour; MulmoClaude sets none), and an abort at it reads as a timeout that may still be running on the server. Verified in the app with a two-scene Remotion movie that took longer than a minute.

### Phone: choose which files it may open (#2911)

- [#2913](https://github.com/receptron/mulmoterminal/pull/2913) — a project declares `mobileFiles: { dirs, extensions }` in `.mulmoterminal.json`; nothing is shared otherwise. `dirs` are contained in the project (lexical and realpath, symlinks out refused) and `extensions` narrowed to md / markdown / html / htm / pdf / png / jpg / jpeg / gif / webp. Three remote-host commands: `listMobileFileProjects`, `listMobileFiles` (newest first, paged, metadata only) and `getMobileFile` (re-checked against the declaration on every call). Small md / html go inline, html behind a CSP placed at the very start; anything larger, and pdf / images, is staged in the owner's Storage under `downloads/{uid}/<uuid>` and deleted by a per-object timer (an hour), a sweep on the next list or open, and a bucket lifecycle rule. Settings shows the key as **Phone files**; it is set in the file only. The phone screen is receptron/mulmoserver#343.

### Collections: custom-view data honours `ids` and `fields` (#2901)

- [#2902](https://github.com/receptron/mulmoterminal/pull/2902) — `GET /api/collections/:slug/view-data` ignored its query and returned every record with every field. It now reads through `manageCollection`'s `getItems`, as MulmoClaude does: `?ids=` narrows rows (unknown ids come back in `missing`), `?fields=` narrows columns (the primary key always included), and the response is `{ collection, count, items, missing?, warning? }`. An unprojected read of more than `MAX_UNSELECTIVE_ITEMS` records is now a 400, as under MulmoClaude; a collection deleted after its token was minted answers 400 instead of 404.

### Dependencies

- [#2903](https://github.com/receptron/mulmoterminal/pull/2903) — `mulmocast` 2.13.0, `@mulmocast/types` 2.13.0, `@mulmoclaude/core` 5.9.0, `@modelcontextprotocol/sdk` 1.32.1, `marked` 18.1.0, `typescript-eslint` 8.71.1.

## mulmoterminal@8.8.0 — 2026-10-04

> **Setup guide:** [8.8.0 — Apps others can copy, share cards, page themes, and a full-width Conversation that fits](https://receptron.github.io/mulmoterminal/guide/en/v8.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.8.0.html))

### Shared apps: a visitor can make their own copy (receptron/mulmoserver#332)

- [#2889](https://github.com/receptron/mulmoterminal/pull/2889) — publishing an app that declares `"forkable": true` writes the copy MulmoServer's public page offers as "自分のを作る" / "Make your own": `config/fork:view:{id}` for every page (public, member and participant), then the source `config/fork`. An app that is not forkable has every fork document removed, source first, and a withdrawn view takes its copy with it. Publish refuses a source over the one-document limit, and a source or page that names a roster address or the owner uid. The skill asks whether a visitor may make their own copy, and says that declaring it makes every page, the staff pages included, readable by anyone.
- [#2890](https://github.com/receptron/mulmoterminal/pull/2890) — the question box, tally and survey-results templates ship with `"forkable": true`, each with a paragraph on what it costs and how to turn it off. The template test pins the forkable set to exactly these three.

### Shared apps: share cards for social networks (receptron/mulmoserver#336)

- [#2893](https://github.com/receptron/mulmoterminal/pull/2893) — an app can declare `shareCard` (`@receptron/sharedapp` 0.44.0). The question box declares `{ "collection": "questions", "textField": "text" }`: its page moves to `/s/...`, each published question becomes a card with no sender's name, nothing is ever posted for the user, and a card already shown on a social network can stay there after unpublishing. The skill asks whether people should see the app widely on social networks; publish refuses a card collection visitors cannot read or a non-text field.
- [#2894](https://github.com/receptron/mulmoterminal/pull/2894) — `shareCard` can also be `{}` or `{ title }`, a card for the app alone (`sharedapp` 0.45.0). The tally and survey-results templates declare `{}`, since their useful card is the app's own.

### Shared apps: a page theme (receptron/mulmoserver#336)

- [#2897](https://github.com/receptron/mulmoterminal/pull/2897) — `theme` carries bar, barText, background, icon, ticker and banner (`sharedapp` 0.47.0). Publish reads `theme.banner` through the same contained, no-symlink open the public page's HTML uses, sizes it before reading, checks that its bytes are the picture its name says (PNG, JPEG, WebP, SVG), and writes it to `config/banner` while the app is public; it is removed when undeclared, closed or unpublished. The skill gains "Dress the public page" (hex colours only, banner kinds and size), and no longer says publish refuses `theme` without an article page.
- [#2898](https://github.com/receptron/mulmoterminal/pull/2898) — the shared-app guide gains "Spread it, and dress it up" / 「広める・飾る」: `forkable`, `shareCard`, the bar's Share menu, and `theme`.

### Grid: a full-width right pane fits the window again (#2899)

- [#2900](https://github.com/receptron/mulmoterminal/pull/2900) — opening the Conversation pane full width with a long unbreakable line in the conversation pushed the pane, and its reload / expand / close buttons, past the right edge of the window. A flex item whose width is `auto` cannot shrink below its content's widest line, and Tools, Prompts, Conversation, Collections and Question were all sized that way. Their size now comes from one helper that adds `min-width: 0` in full and split mode. Measured on the real app, before and after, at several window widths.

### Blueprints

- [#2892](https://github.com/receptron/mulmoterminal/pull/2892) ([#2891](https://github.com/receptron/mulmoterminal/issues/2891)) — the document tasks run chaffjs 0.21. In 0.21 a too-long sentence is a note rather than a warning, so the polish `oshirase` and `tejun` samples and the adopt `help-pages` sample each gained a finding 0.21 reports as a warning (an empty intensifier, a "here" link, a dropped-ら verb form), and their descriptions no longer promise to split long sentences.

### Dependencies

- [#2895](https://github.com/receptron/mulmoterminal/pull/2895), [#2896](https://github.com/receptron/mulmoterminal/pull/2896) — `@receptron/sharedapp` 0.45.0 and 0.47.0, with the share-card and page-theme changes above.

## mulmoterminal@8.7.0 — 2026-10-03

> **Setup guide:** [8.7.0 — Surveys that show their results, printable STL, and a set-aside cell that stays put](https://receptron.github.io/mulmoterminal/guide/en/v8.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.7.0.html))

### Shared apps: a survey whose results respondents see (#2882)

- [#2884](https://github.com/receptron/mulmoterminal/pull/2884) — a `survey-results` template: the `survey` form, plus per-question choice counts and shares shown to a respondent after they answer, while the address, name and free text stay with the owner. The `tally` split again: the chosen answers live in `tallies` (`public.read`, `answers` + `status` only, no `emailField`), everything else in a private `responses`, joined by the per-app pseudonym (`protocol` 3.0.0). `answers` is free text the rules never inspect, so the public page counts only declared questions and choices and never draws a string it read from a tally; the owner's `/m/` page keeps undeclared values, marked as such. Answering and sending the name/comment are two presses (one write each), `tallies` first. `survey` stays the default and points to the new template.

### Shared apps: no uid in a world-readable row (receptron/mulmoserver#325)

- [#2879](https://github.com/receptron/mulmoterminal/pull/2879) — `uidForm: "pseudonym"` (`sharedapp` 0.41.0): a `uidField` can hold the submitter's per-app pseudonym instead of the uid. The host writes it in participant submissions and the preview, and finds the reader's own rows by it.
- [#2880](https://github.com/receptron/mulmoterminal/pull/2880) — `project-board` (`names` by pseudonym id, `assignments.uid` with `uidForm`) and `magazine` (`articles.byUid` with `uidForm`) stop publishing the uid; both declare `protocol` 3.0.0. The template test now also refuses a public `uidField` without `uidForm`. Apps already published from the old templates keep their uid ids until rebuilt.

### Set aside: a cell no longer wakes on a reconnect (#2885)

- [#2886](https://github.com/receptron/mulmoterminal/pull/2886) — a set-aside cell came back to full strength with nobody typing after its socket had been down for more than 30 seconds. Its PTY had been reaped, the reconnect attached a new tmux client, tmux queried it (device attributes, colours) and xterm.js's answers counted as typing. The browser now uses the server's reply classifier (`common/terminalReplies.ts`, #1693) and ignores a finished emulator reply; a key that only starts like one (Alt+[ is `ESC[`) still wakes the cell. The shared list also gained the rest of the replies xterm.js writes (DEC private cursor position, `ESC[0n`, mode reports, window size reports, OSC 4, DECRQSS), so these no longer count as the user typing since a question on the server either. Shift+F3 has the shape of a cursor position report and does not wake a set-aside cell.

### ShapeScript: printable STL export, and CSG through manifold

- [#2876](https://github.com/receptron/mulmoterminal/pull/2876) — new host tool **`exportShapeScriptStl`** (`@gui-chat-plugin/shapescript@8.2.1`) writes a model as one watertight solid for a 3D printer: every top-level part merged (no `union` needed), in millimetres (`unitScale`: mm per unit, default 1), Z up, resting on Z = 0. It answers the file's absolute path and a printability report — size, parts merged and skipped, bodies, genus, volume, non-manifold edges after a slicer-style merge, and warnings for parts that only touch, parts with nothing to print, and loose pieces. A 10 x 10 x 10 cube lattice (4,961 parts) exports in about 7 s; the language prompt tells the agent to write such lattices as loose parts at `detail 8`.
- ShapeScript's CSG (`union`, `difference`, `intersection`, `xor`, `stencil`) now runs through **manifold** in both the server and the browser, so a model is built by one engine wherever it is shown or exported. Results are watertight and keep each operand's colour; it is 2-3x faster on the shipped models, and a lattice inside a `union` now previews (10 x 10 x 10 in about 8 s) where it used to be refused at the time limit. On the shipped models the renders differ from before in at most 0.12% of pixels. manifold's WebAssembly (about 210 KB gzipped) loads before the app mounts; if it ever fails to load, CSG stays on three-bvh-csg as before.
- `renderShapeScript` no longer fails with "Navigating frame was detached" on large models. The render page received the whole scene in one response, and Chromium drops a response of about 100 MB or more, so every 20 x 20 x 20 lattice failed. The scene now arrives in parts of at most 16 MB; those lattices render in about 11-17 s (shapescript 8.2.1).

### Blueprints: room to answer (#2881)

- [#2883](https://github.com/receptron/mulmoterminal/pull/2883) — free-text interview questions are a resizable multi-line field (3 rows; 4 for one-per-line lists) instead of a one-line input at 12px; inputs, selects and labels go to 14px. A question whose answer is one value declares `short: true` in `hearing.json` and keeps one line (the schema refuses it elsewhere). A question can carry a `placeholder` (an example answer), replaced by a pack's `locales/en.json` like `label` / `why`; every text question in all 14 packs has one, in Japanese and English.

### Dependencies

- [#2877](https://github.com/receptron/mulmoterminal/pull/2877), [#2888](https://github.com/receptron/mulmoterminal/pull/2888) — `@receptron/sharedapp` 0.40.0 (publish writes `publishField` on each collection document), 0.41.0 with #2879, then 0.43.0: an app can declare `forkable` (0.42.0, the fork source for MulmoServer's copy-an-app page) and a `@receptron/sharedapp/browser` entry (0.43.0). MulmoTerminal does not yet write the fork source on publish.
- [#2887](https://github.com/receptron/mulmoterminal/pull/2887) — `@gui-chat-plugin/shapescript` 8.2.2 (an internal refactor, no change in behaviour).
- [#2878](https://github.com/receptron/mulmoterminal/pull/2878) — routine updates: `@google/genai` 2.27, `@modelcontextprotocol/sdk` 1.32, `@mulmoclaude/core` 5.8.1, `@mulmoclaude/accounting-plugin` 4.0.2, `material-symbols`, `vue-i18n`, `eslint`, `vue-tsc`, `@types/node`.

## mulmoterminal@8.6.0 — 2026-10-03

> **Setup guide:** [8.6.0 — See what each session runs, and shared apps that show only what you choose](https://receptron.github.io/mulmoterminal/guide/en/v8.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.6.0.html))

### Processes page (#2219)

- [#2871](https://github.com/receptron/mulmoterminal/pull/2871) — **More features → Processes** (`/processes`, also in the command palette) shows what mulmoterminal has left running. The Processes tab lists each tmux session with the process tree under its panes (CPU, memory, elapsed); **End** sends SIGTERM, then SIGKILL if the same process is still there after a grace period, and busy or day-old processes are highlighted but never ended for you. The Worktrees tab lists managed worktrees with what keeps each from going (missing folder, uncommitted or untracked files, commits not in the base, a terminal standing in it); one with none gets **Remove** through `POST /api/worktrees/cleanup/remove`, which checks everything again first. It reads only while the page is open.

### Shared apps: what visitors see

- [#2865](https://github.com/receptron/mulmoterminal/pull/2865) — a `question-box` template (#2864): anonymous questions in a collection that declares `publishField` and sits in `public.readPublished`, so visitors see only the ones the owner publishes from MulmoServer's `/m/{slug}`; the desk answers with `view.correct` and moves `asked → answered`.
- [#2873](https://github.com/receptron/mulmoterminal/pull/2873) — a `tally` template (#2872), the fourth answer to "should visitors see what was sent": only the totals. Votes (`choice` + `status`, in `public.read`) and names and comments (private) live in separate anonymous collections joined by id; the page counts.
- [#2863](https://github.com/receptron/mulmoterminal/pull/2863) — the preview shows only the published rows of a `readPublished` collection (#2861), filtering in production's order (published, then own, then cap), so a page tried locally never shows more than it will live.
- [#2874](https://github.com/receptron/mulmoterminal/pull/2874), [#2875](https://github.com/receptron/mulmoterminal/pull/2875) — per-app pseudonym ids (`idFrom: "pseudonym"` / `"pseudonym+field"`, `sharedapp` 0.39.0): a world-readable row's id is `sha256(uid + ":" + aid)` and can no longer be joined to the same person's rows in another app. The host writes and finds such rows in submissions, the preview and the participant view; `APP_PROTOCOL` is 3.0.0; `schedule-poll` and `tally` use it, and a template test refuses a public collection whose id is built from the uid.

### Shared-app booking templates: the booker cancels where they can reach it (#2807)

- [#2869](https://github.com/receptron/mulmoterminal/pull/2869) — `meeting-room`, `salon` and `gym` put the booker's cancellation on a `participant` page (`/p/{slug}`), which only addresses in `members` can open, so a visitor who booked from the public page could never reach it. The public page does receive the reader's own rows in `viewer.mine` (matched by `emailField` / `uidField`), but without their status, so each template follows its statuses: `meeting-room` and `class-seats` (one status) list the booker's own bookings on the public page and withdraw them there (`class-seats` gains `selfDelete`); `salon` (several statuses) sends the customer to the shop and its desk moves the booking to `cancelled`, now also from `pending`; `gym` keeps `/p/` and says only invited members reach it. Specs pin that no template taking public submissions relies on a participant page for those people, and that every withdraw has a delete declared.

  > **If you published an app from `meeting-room`, `salon` or `gym` before this release:** nothing in it changes — its records, its URLs and its declaration are as they were. But its `/p/{slug}` cancellation page was never reachable for customers who booked from the public page, and it still is not. To fix an existing app, ask the agent to move it to the new template's shape (for `meeting-room`: a "your bookings" list with withdraw on the public page) and publish again. Until then, tell customers to contact you to cancel.

### Shared-app skill: ask whether visitors see what was sent (#2862)

- [#2866](https://github.com/receptron/mulmoterminal/pull/2866) — the skill asks, before building, whether the public page shows the records people send: nobody (neither `public.read` nor `public.readPublished`), only the ones the owner chooses (`publishField` + `public.readPublished`, switched per row at `/m/{slug}`), or everyone (`public.read`, no `emailField`). "Only the totals" became a fourth answer in #2873. A spec runs each choice and each refusal the skill lists through sharedapp's publish gate.

### Blueprints

- [#2859](https://github.com/receptron/mulmoterminal/pull/2859) — the work list says when it failed to load, with **Try again**, and refuses a repeated target id (#2858).

### Dependencies

- [#2860](https://github.com/receptron/mulmoterminal/pull/2860), [#2867](https://github.com/receptron/mulmoterminal/pull/2867), [#2868](https://github.com/receptron/mulmoterminal/pull/2868) — `@receptron/sharedapp` 0.37.0 (`publishField` + `readPublished`, `withdrawUntilField`), 0.38.0 (`stampField` on each collection document), 0.38.1 (refuses a `selfUpdate` that can rewrite a window ref).

## mulmoterminal@8.5.0 — 2026-10-02

> **Setup guide:** [8.5.0 — Answer a blueprint's questions at the approval screen, and blueprints in English](https://receptron.github.io/mulmoterminal/guide/en/v8.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.5.0.html))

### Blueprints: send changes and answers at a document gate

- [#2855](https://github.com/receptron/mulmoterminal/pull/2855) — a document build's review gate gets the conversation an app build's spec review already had, under its own words ("Send changes or answers"). Each gate declares the files its conversation may change (`revises`, beside `reads`): most reads are views a check draws from a JSON record, so the session is told to change the records and leave the views alone; a build started before its pack declared `revises` reads them from the pack. When a revision ends, the check of the step before the gate runs again, redrawing the views, and a failure is added to the conversation (`check-failed`) with the check's output.
- [#2857](https://github.com/receptron/mulmoterminal/pull/2857) — approval is refused (`revision-check-failed`) while the conversation's last entry is a failed re-check, until a later revision passes; stopping the build stays allowed. The re-check also runs after a lost revision session, and an installed pack whose gate names reads but no `revises` is refused.

### Blueprints in English (#2634)

- [#2838](https://github.com/receptron/mulmoterminal/pull/2838) — the document packs carry `locales/en.json` overlays: names, descriptions, interview questions and option labels, step names and examples. Overlays replace words only, never values, so stored answers are the same in either language; a broken or stale overlay is refused when a pack is installed.
- [#2843](https://github.com/receptron/mulmoterminal/pull/2843) — the same for the app packs.
- [#2847](https://github.com/receptron/mulmoterminal/pull/2847) — the build list and the run view show step names in the screen's language (`?lang=`).

### Blueprints: more kinds of document, questions with choices, and the work list

- [#2853](https://github.com/receptron/mulmoterminal/pull/2853) — polish and adopt offer every genre chaff measures (24 kinds; 11 added: owned media, press release, meeting notes, statute, FAQ, glossary, judgment, patent, play, speech, transcript), each with viewpoints for reading it. A spec pins the list to chaff's genres.
- [#2856](https://github.com/receptron/mulmoterminal/pull/2856) — the run view shows the work list a build keeps in `.blueprint/targets.json` as a table under the current step: order, title, kind and status, the row waiting for a decision tinted, and a click opening its why, proof, files, pull request and note (#2851). Read through `GET /api/blueprints/runs/:id/targets`; a malformed file is reported, never thrown.
- [#2854](https://github.com/receptron/mulmoterminal/pull/2854) — a step's agent can offer a question as `CHOICES` with what each costs and a `RECOMMEND`; the run view shows one button per choice and keeps the free-text answer. Malformed choices are refused with a 400 the agent can read.

### Launch form

- [#2842](https://github.com/receptron/mulmoterminal/pull/2842) — a launch directory starting with `~` is expanded to the home directory, in the launch form and in the worktree routes.

### Fixes and internals

- [#2849](https://github.com/receptron/mulmoterminal/pull/2849) — a Claude, Codex or Copilot spawn that throws releases the full-GUI-MCP ("all tools") claim it recorded (#2848).
- [#2839](https://github.com/receptron/mulmoterminal/pull/2839), [#2844](https://github.com/receptron/mulmoterminal/pull/2844), [#2845](https://github.com/receptron/mulmoterminal/pull/2845), [#2846](https://github.com/receptron/mulmoterminal/pull/2846) — duplicated session/ws route preambles, heat figure props and agent PTY starts moved into shared pieces (#2822), no behaviour change.
- [#2840](https://github.com/receptron/mulmoterminal/pull/2840) — the feature reference lists the Skills viewer.

## mulmoterminal@8.4.0 — 2026-10-02

> **Setup guide:** [8.4.0 — Find a skill on skills.sh, and Claude cells keep their scrollbar](https://receptron.github.io/mulmoterminal/guide/en/v8.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.4.0.html))

### Skills viewer: search skills.sh (#2835)

- [#2837](https://github.com/receptron/mulmoterminal/pull/2837) — the Skills viewer gets a second mode, **skills.sh**, which searches the public skills directory for skills that are not on disk and reads one before installing it: its `SKILL.md`, every file it would bring, and a warning that lists the files that can run code. Nothing is installed; the pane shows the `npx skills add <owner/repo> --skill <name>` line to copy and run, and a link to the skill's page. The server calls the two endpoints the official `npx skills` CLI uses (`skills.sh/api/search`, `skills.sh/api/download/…`) through new routes `GET /api/skills/remote/search` and `GET /api/skills/remote/skill`, and only when **Search** is pressed. Every answer is schema-checked; names that would not go safely into a URL are dropped, hits and snapshot files are capped, and the body is read through a capped reader that stops at 8 MB. A `SKILL.md` — off skills.sh, and on disk in the local mode too — is drawn with every image as a link (`MarkdownProse` `imagesAsLinks`), so a relative image cannot request this app's routes when the page renders.
- [#2821](https://github.com/receptron/mulmoterminal/pull/2821) — the Skills viewer opens from the command palette, and through a new app action `screen-skills` from a `keymap` binding or a `run: "action"` header button.

### Claude cells keep their scrollbar (#2808)

- [#2833](https://github.com/receptron/mulmoterminal/pull/2833) — Claude Code can turn its fullscreen renderer on by itself when `tui` is unset, which draws on the alternate screen: the cell lost its scrollbar and a selection could not grow past one screen. A Claude spawn (plain and custom agents) now adds `CLAUDE_CODE_NO_FLICKER=0` **only when nobody chose a renderer** — no top-level `tui` in the session home's `settings.json` or the folder's `.claude/settings.json` / `.claude/settings.local.json`, and neither `CLAUDE_CODE_NO_FLICKER` nor `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` in the server's environment — because the variable is read before `tui` and would otherwise switch off a fullscreen someone chose. New FAQ entry `#claude-fullscreen`.

### Blueprints

- [#2836](https://github.com/receptron/mulmoterminal/pull/2836) — the new-build form has a **report language** select beside the usecase and base. It starts as the screen's language, names each language in its own words, and is what the build records as `run.language` (before, always the screen's). A form kept across the trust detour and a follow-up started from "Next steps" carry it. Documents keep their own language. Refs #2634.
- [#2832](https://github.com/receptron/mulmoterminal/pull/2832), [#2834](https://github.com/receptron/mulmoterminal/pull/2834) ([#2831](https://github.com/receptron/mulmoterminal/issues/2831)) — a local-base app refused every change from its own screen under `yarn dev` with 403, because a string proxy entry gets `changeOrigin: true` from Vite and the API's same-origin guard then saw a different `Host`. The scaffold now writes the proxy as `{ target, changeOrigin: false }`, and a new check `checks/dev-proxy.mjs` loads each `vite.config.*` through Vite's resolved config (plugin `config` hooks included, `.cts`/`.cjs` names too) and flags a string entry, `changeOrigin: true`, or a proxy that sets `Host`/`Origin` itself; the scaffold check and the run-check run it.

### Internal

- [#2823](https://github.com/receptron/mulmoterminal/pull/2823), [#2824](https://github.com/receptron/mulmoterminal/pull/2824), [#2825](https://github.com/receptron/mulmoterminal/pull/2825), [#2826](https://github.com/receptron/mulmoterminal/pull/2826), [#2827](https://github.com/receptron/mulmoterminal/pull/2827), [#2828](https://github.com/receptron/mulmoterminal/pull/2828), [#2829](https://github.com/receptron/mulmoterminal/pull/2829) ([#2822](https://github.com/receptron/mulmoterminal/issues/2822)) — duplicated code found by the duplication scan lifted into shared helpers and components (settings editors, anchored menus, server routes, the full-screen overlay frame, the file panels' keyboard, and others), with no change in behaviour.
- [#2830](https://github.com/receptron/mulmoterminal/pull/2830) — dependency updates.

## mulmoterminal@8.3.0 — 2026-10-01

> **Setup guide:** [8.3.0 — A Skills viewer, and apps from a collection keep MulmoTerminal's look](https://receptron.github.io/mulmoterminal/guide/en/v8.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.3.0.html))

### Skills viewer (#2815)

- [#2816](https://github.com/receptron/mulmoterminal/pull/2816) — **More features → Skills** lists every Claude skill on disk in three columns: place, its skills, the chosen `SKILL.md`. The places are `~/.claude/skills`, each plugin enabled in the user settings and installed for the user (skills named `plugin:skill`), and the `.claude/skills` of each folder a grid terminal has run in, taken from the remembered cwd history; a folder with no skills is left out, and one whose skills dir is the user dir is not listed twice. A folder skill that shares a name with a user skill is marked as overriding it. The search matches every typed word against the name, description and folder and narrows the first two columns together. New read-only routes `GET /api/skills/catalog` and `GET /api/skills/doc`; the latter answers only for the user dir, an enabled user plugin, or a remembered folder, a safe slug, and a file up to 1 MB. Project-scoped plugin installs and built-in skills are not listed yet.

### Blueprints: an app from a collection keeps MulmoTerminal's look (#2817)

- [#2820](https://github.com/receptron/mulmoterminal/pull/2820) — the from-collection interview asks for the look: the same as MulmoTerminal (default) or a soft, crisp or calm template. `blueprints/from-collection/design/mulmoterminal.md` holds the collection plugin's screen classes, and each template is an `@theme` block that redefines the colours and radii those classes use. A new step, Match the look, restyles the built screens and writes `DESIGN.md`, which later steps follow; its check builds the app and confirms the tokens, the screens' classes and the icon font are in the build.

### Docs

- [#2819](https://github.com/receptron/mulmoterminal/pull/2819) — `docs/guide/{en,ja}/feature-list.md`: every capability, one line each with the release it arrived in, grouped by area, with `as_of` pinned to `package.json` by a spec. The release procedure now updates it.

## mulmoterminal@8.2.0 — 2026-10-01

> **Setup guide:** [8.2.0 — Blueprint steps repair themselves, and closed cells can be reopened](https://receptron.github.io/mulmoterminal/guide/en/v8.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.2.0.html))

### Blueprints: a failing step recovers by itself (#2811)

- [#2812](https://github.com/receptron/mulmoterminal/pull/2812) — on a retry the prompt names the check script and tells the agent to read it, never change it, when the output does not say how to fix the failure. The actions check (`from-collection/checks/actions.sh`) lists the test titles it read and its counting rule (`it` / `test` imported from vitest; `describe` does not count), and the actions skills mention the describe pitfall.
- [#2813](https://github.com/receptron/mulmoterminal/pull/2813) — a step gets five attempts instead of three, and from the fourth each attempt is a repair: the run keeps every failed check's output since the step last started afresh (`failureOutputs`), and the prompt shows them all and asks the agent to work out why every attempt still failed. A run that stopped at the old limit of three resumes with repairs.
- [#2814](https://github.com/receptron/mulmoterminal/pull/2814) — a build waiting on a folder another build holds (`folder-busy`) is retried when that build stops working, one at a time under the folder lock, and on startup. Failing to write `.blueprint/answers.json` is retried like a failed check instead of stopping. A step that used up its attempts says so on the run page, with what **Try again** does. Untrusted folders still stop for a person.

### Terminals

- [#2802](https://github.com/receptron/mulmoterminal/pull/2802) ([#2800](https://github.com/receptron/mulmoterminal/issues/2800)) — recently closed cells are listed in the command palette as "Reopen: …" and reopened beside the current terminal (an agent resumes its conversation; a shell comes back fresh in the same directory). A new keymap / header action `terminal-reopen` reopens the newest one. The list is kept in the browser.
- [#2801](https://github.com/receptron/mulmoterminal/pull/2801) ([#2799](https://github.com/receptron/mulmoterminal/issues/2799)) — the toolbar's right-side icons are grouped so buttons that come and go no longer move the permanent ones; the command palette and Settings stay at the right end. Update is an icon with an accent dot instead of a text pill, and its popover text is localized.

### Shared apps

- [#2804](https://github.com/receptron/mulmoterminal/pull/2804) ([#2803](https://github.com/receptron/mulmoterminal/issues/2803)) — two templates: `class-seats` (a class with a capacity; visitors see seats left, never who booked; cancelling at the desk) and `schedule-poll` (one anonymous answer per participant, correctable until the organiser moves the deadline).

### Blueprints: chaff

- [#2806](https://github.com/receptron/mulmoterminal/pull/2806) ([#2805](https://github.com/receptron/mulmoterminal/issues/2805)) — the document blueprints pin chaffjs 0.18. preferred-term's fix line now names the spelling to use; the new experimental rule is not read by any check.

### ShapeScript comes from `@gui-chat-plugin/shapescript` ([#2810](https://github.com/receptron/mulmoterminal/pull/2810))

- The ShapeScript plugin moved out of MulmoClaude into [receptron/gui-chat-plugins](https://github.com/receptron/gui-chat-plugins) ([gui-chat-plugins#13](https://github.com/receptron/gui-chat-plugins/pull/13)), and MulmoTerminal now takes it from there as `@gui-chat-plugin/shapescript@8.0.0` instead of `@mulmoclaude/shapescript-plugin@7.1.0`. The tools and the view are the same. 8.0.0 also fixes two things the move's review found: a script could inject markup into the page `renderShapeScript` rasterises (through `</script>` in an object name), and the published types needed `@types/three` without declaring it.

### Dependencies

- [#2798](https://github.com/receptron/mulmoterminal/pull/2798) — dependency updates.

## mulmoterminal@8.1.0 — 2026-10-01

> **Setup guide:** [8.1.0 — See what a document task changed, and more examples to try](https://receptron.github.io/mulmoterminal/guide/en/v8.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.1.0.html))

### Blueprints: seeing and continuing the work

- [#2793](https://github.com/receptron/mulmoterminal/pull/2793) ([#2792](https://github.com/receptron/mulmoterminal/issues/2792)) — the finished screen shows each document a build kept an original of, compared with the file now.
- [#2795](https://github.com/receptron/mulmoterminal/pull/2795) ([#2794](https://github.com/receptron/mulmoterminal/issues/2794)) — it also compares a review's proposed copies (`<name>.proposed<ext>`) with their documents.
- [#2797](https://github.com/receptron/mulmoterminal/pull/2797) ([#2796](https://github.com/receptron/mulmoterminal/issues/2796)) — that comparison follows the app's theme, custom themes included.
- [#2781](https://github.com/receptron/mulmoterminal/pull/2781) ([#2780](https://github.com/receptron/mulmoterminal/issues/2780)) — polish can work through the findings adopt shelved: it asks whether to fix the shelved ones too.
- [#2783](https://github.com/receptron/mulmoterminal/pull/2783) ([#2782](https://github.com/receptron/mulmoterminal/issues/2782)) — after adopting chaff, the finished screen offers polish on the same places, to work through the shelved findings.
- [#2765](https://github.com/receptron/mulmoterminal/pull/2765) ([#2764](https://github.com/receptron/mulmoterminal/issues/2764)) — after aligning terms, the finished screen offers polish on the same documents.
- [#2779](https://github.com/receptron/mulmoterminal/pull/2779) ([#2778](https://github.com/receptron/mulmoterminal/issues/2778)) — polish reads specifications and READMEs for what their readers need.
- [#2763](https://github.com/receptron/mulmoterminal/pull/2763) ([#2762](https://github.com/receptron/mulmoterminal/issues/2762)) — verify checks unit price × quantity and tax, not only totals.

### Blueprints: examples

- [#2755](https://github.com/receptron/mulmoterminal/pull/2755) ([#2754](https://github.com/receptron/mulmoterminal/issues/2754)) — a polish example for a regulation.
- [#2773](https://github.com/receptron/mulmoterminal/pull/2773) ([#2772](https://github.com/receptron/mulmoterminal/issues/2772)) — a polish example for an English blog post.
- [#2757](https://github.com/receptron/mulmoterminal/pull/2757) ([#2756](https://github.com/receptron/mulmoterminal/issues/2756)) — a compare example for a regulation revision.
- [#2759](https://github.com/receptron/mulmoterminal/pull/2759) ([#2758](https://github.com/receptron/mulmoterminal/issues/2758)) — a summarize example for a report, written for a named reader.
- [#2761](https://github.com/receptron/mulmoterminal/pull/2761) ([#2760](https://github.com/receptron/mulmoterminal/issues/2760)) — a verify example for an estimate.
- [#2767](https://github.com/receptron/mulmoterminal/pull/2767) ([#2766](https://github.com/receptron/mulmoterminal/issues/2766)) — a review example for terms of service.
- [#2769](https://github.com/receptron/mulmoterminal/pull/2769) ([#2768](https://github.com/receptron/mulmoterminal/issues/2768)) — an ask example across two documents that disagree.

### Blueprints: fixes

- [#2785](https://github.com/receptron/mulmoterminal/pull/2785) ([#2784](https://github.com/receptron/mulmoterminal/issues/2784)) — the new-build form shows one example per task, the rest one click away.
- [#2787](https://github.com/receptron/mulmoterminal/pull/2787) ([#2786](https://github.com/receptron/mulmoterminal/issues/2786)) — document tasks are listed most-used first.
- [#2789](https://github.com/receptron/mulmoterminal/pull/2789) ([#2788](https://github.com/receptron/mulmoterminal/issues/2788)) — polish's report puts the writer's questions right after what was polished.
- [#2771](https://github.com/receptron/mulmoterminal/pull/2771) ([#2770](https://github.com/receptron/mulmoterminal/issues/2770)) — style starts with the usual answers for language and strictness.
- [#2775](https://github.com/receptron/mulmoterminal/pull/2775) ([#2774](https://github.com/receptron/mulmoterminal/issues/2774)) — glossary gives each kind of document its own genre (`by_path`).
- [#2777](https://github.com/receptron/mulmoterminal/pull/2777) ([#2776](https://github.com/receptron/mulmoterminal/issues/2776)) — polish no longer reports a missing STYLE.md when only chaff.yaml is needed.
- [#2791](https://github.com/receptron/mulmoterminal/pull/2791) ([#2790](https://github.com/receptron/mulmoterminal/issues/2790)) — the document tasks run chaffjs 0.17.

## mulmoterminal@8.0.0 — 2026-09-30

> **Setup guide:** [8.0.0 — Every directory setting in a form, one click from its terminal](https://receptron.github.io/mulmoterminal/guide/en/v8.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v8.0.0.html))

A major version because a directory's settings no longer need its file: every key a
`.mulmoterminal.json` can hold is now edited from **Settings → Directory settings → Change here**
([#2722](https://github.com/receptron/mulmoterminal/issues/2722)). Nothing that worked before stops
working; the file, the Files pane and the skills remain ways to write the same keys.

### Directory settings in a form

- [#2733](https://github.com/receptron/mulmoterminal/pull/2733) ([#2723](https://github.com/receptron/mulmoterminal/issues/2723)) — **Change here**, under a directory's values: name, the seven
  chrome colours, terminal theme, font size, font family and grid priority, each saved on its own and applied at
  once; **Use global** takes a key out. Saves go through a new `PUT /api/dir-config`, which changes only the keys
  it names, keeps everything else and its order, refuses to write over a file that is not a JSON object, backs
  up what it replaces, and writes a key where `.mulmoterminal.local.json` already holds it.
- [#2737](https://github.com/receptron/mulmoterminal/pull/2737) ([#2724](https://github.com/receptron/mulmoterminal/issues/2724)) — the header's status style (`headerStatusTint`), its colour per status
  (`headerStatusColors`, with the same editor as the global setting) and the terminal palette (`colors`).
- [#2742](https://github.com/receptron/mulmoterminal/pull/2742) ([#2725](https://github.com/receptron/mulmoterminal/issues/2725)) — the model a directory's sessions start on (`provider` / `model`, from the
  providers that can start a session), the closing-summary switch (`appendSystemPrompt`) and extra directories
  (`addDirs`).
- [#2743](https://github.com/receptron/mulmoterminal/pull/2743) ([#2726](https://github.com/receptron/mulmoterminal/issues/2726)) — the icon, the terminal background and the attention sounds (`sound`, and
  `sounds` per kind). A directory's all-kind `sound` now also takes a shipped preset (`preset:<id>`), as `sounds`
  always did; before, a preset there was silently dropped.
- [#2746](https://github.com/receptron/mulmoterminal/pull/2746) ([#2727](https://github.com/receptron/mulmoterminal/issues/2727)) — header buttons, chips and command-palette entries (`buttons` / `chips` /
  `commands`), with the same editors as the global lists, through `POST /api/dir-config/entries`. A new palette
  command is given an id no header button of the directory has, since a clashing one is never shown. The global
  button and chip routes now share their request handling with it, unchanged in behaviour.
- [#2750](https://github.com/receptron/mulmoterminal/pull/2750) ([#2728](https://github.com/receptron/mulmoterminal/issues/2728)) — the Skill menu (`skills`, suggested from every skill the directory can
  see and reorderable), the Mulmo menu's decks (`decks`) and per-worktree variables (`worktreeEnv`). Every key the
  file can hold is now in the form. **This checkout only** / **Share** moves a key between `.mulmoterminal.json`
  and `.mulmoterminal.local.json` (`POST /api/dir-config/move`), value as written.
- [#2752](https://github.com/receptron/mulmoterminal/pull/2752) ([#2729](https://github.com/receptron/mulmoterminal/issues/2729)) — a terminal's path menu has **This directory's settings**, which opens
  Settings on that directory with its row open.

### Settings

- [#2719](https://github.com/receptron/mulmoterminal/pull/2719) ([#2717](https://github.com/receptron/mulmoterminal/issues/2717)) — **Settings → Release notes** lists every version up to the running one and
  shows each release's dated guide, the page the What's new dialog shows once after an upgrade.

### Blueprints

- [#2720](https://github.com/receptron/mulmoterminal/pull/2720) — a new document task that collects a glossary from documents (definitions, terms defined
  twice, words spelled more than one way) and, when asked, puts the spellings to use into the folder's
  `chaff.yaml`.
- [#2740](https://github.com/receptron/mulmoterminal/pull/2740) — a new document task that sets chaff up in an existing folder with today's findings
  shelved in a baseline, and optionally a GitHub workflow that puts new findings on pull requests.
- [#2749](https://github.com/receptron/mulmoterminal/pull/2749) ([#2748](https://github.com/receptron/mulmoterminal/issues/2748)) — that workflow is offered only where the folder is a git repository.
- [#2747](https://github.com/receptron/mulmoterminal/pull/2747) ([#2732](https://github.com/receptron/mulmoterminal/issues/2732)) — polish measures contracts, regulations and manuals as kinds of their own.
- [#2753](https://github.com/receptron/mulmoterminal/pull/2753) ([#2751](https://github.com/receptron/mulmoterminal/issues/2751)) — a polish example for a manual, to try that kind without documents of one's own.
- [#2731](https://github.com/receptron/mulmoterminal/pull/2731) — the document packs run chaffjs 0.16.
- [#2741](https://github.com/receptron/mulmoterminal/pull/2741) — the new-build form asks the task first, and the base only when the task has more than one.
- [#2744](https://github.com/receptron/mulmoterminal/pull/2744) ([#2735](https://github.com/receptron/mulmoterminal/issues/2735)) — "this folder's style" is offered only where its files are.
- [#2745](https://github.com/receptron/mulmoterminal/pull/2745) — a folder the server cannot read is no longer taken for one without the file.

### Shared apps

- [#2738](https://github.com/receptron/mulmoterminal/pull/2738) ([#1927](https://github.com/receptron/mulmoterminal/issues/1927)) — the two places a first run stops say what to press: sign in from the
  toolbar's Remote host control, and restart an open terminal after changing its GUI tools.
- [#2736](https://github.com/receptron/mulmoterminal/pull/2736) ([#1963](https://github.com/receptron/mulmoterminal/issues/1963)) — inviting a new address says it goes into the committed `app.json`.
- [#2730](https://github.com/receptron/mulmoterminal/pull/2730) ([#2588](https://github.com/receptron/mulmoterminal/issues/2588)) — a replaced preview frame no longer ends a headless run.

### Docs

- [#2718](https://github.com/receptron/mulmoterminal/pull/2718) — a page on turning a collection into an app.
- [#2739](https://github.com/receptron/mulmoterminal/pull/2739) ([#1812](https://github.com/receptron/mulmoterminal/issues/1812)) — FAQ: a conversation moved to the background continues under a new
  session id.

## mulmoterminal@7.3.0 — 2026-09-30

> **Setup guide:** [7.3.0 — Header buttons of every kind, folders included, and PDF / video in the Files pane](https://receptron.github.io/mulmoterminal/guide/en/v7.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v7.3.0.html))

### Settings

- [#2702](https://github.com/receptron/mulmoterminal/pull/2702) ([#2622](https://github.com/receptron/mulmoterminal/issues/2622)) — Settings → Header buttons and chips also adds **open** buttons (a URL, a folder in the Files view
  or the file manager, a new shell in a folder, a view of the app, this branch's PR, a file picker) and **action**
  buttons (a named operation, listed by the keyboard-shortcut labels).
- [#2709](https://github.com/receptron/mulmoterminal/pull/2709) ([#2622](https://github.com/receptron/mulmoterminal/issues/2622)) — a **pencil** on a button's row edits it in place; its id, `order` and `emoji` stay.
- [#2711](https://github.com/receptron/mulmoterminal/pull/2711) ([#2622](https://github.com/receptron/mulmoterminal/issues/2622)) — **folders**: put a button into an existing or a new folder, take it out (the folder goes with
  its last button), edit or remove the buttons inside, and change a folder's name, icon and condition.
- [#2701](https://github.com/receptron/mulmoterminal/pull/2701) ([#2669](https://github.com/receptron/mulmoterminal/issues/2669)) — a Settings box for the experimental `remoteServer`, plus guide notes on Codex's headless
  sign-in, the `dev:server` / `dev:client` split and an example Dockerfile.
- [#2700](https://github.com/receptron/mulmoterminal/pull/2700) ([#2693](https://github.com/receptron/mulmoterminal/issues/2693)) — Recommended keys count keys held by entries this version does not know as taken, and send
  one request at a time.

### Files

- [#2716](https://github.com/receptron/mulmoterminal/pull/2716) ([#2674](https://github.com/receptron/mulmoterminal/issues/2674)) — the Files pane **shows a PDF, a video and an audio file** instead of refusing them as too
  large to edit; a text file too large to edit offers **Open in OS**.
- [#2714](https://github.com/receptron/mulmoterminal/pull/2714) ([#2674](https://github.com/receptron/mulmoterminal/issues/2674)) — the raw file route no longer caps PDF, audio and video at 25 MiB.
- [#2708](https://github.com/receptron/mulmoterminal/pull/2708) ([#2694](https://github.com/receptron/mulmoterminal/issues/2694)) — the tree's row menu is translated, the tree's empty space has a New file / New folder menu,
  and a rename or Trash no longer reopens the file you moved away from.
- [#2703](https://github.com/receptron/mulmoterminal/pull/2703) ([#2694](https://github.com/receptron/mulmoterminal/issues/2694)) — more Windows device names are refused, and a long extension no longer blocks the Trash.
- [#2698](https://github.com/receptron/mulmoterminal/pull/2698) ([#2692](https://github.com/receptron/mulmoterminal/issues/2692)) — Preview code-copy follow-ups: joiners inside words are not flagged, a closed dialog stays
  closed, and the copy button no longer scrolls away.

### Command palette

- [#2699](https://github.com/receptron/mulmoterminal/pull/2699) — the acting terminal's **Run-menu scripts** and **Skill-menu skills** are rows in the palette's `>` scope.

### Blueprints

- [#2705](https://github.com/receptron/mulmoterminal/pull/2705) ([#2689](https://github.com/receptron/mulmoterminal/issues/2689)) — a new task compares two versions of a document **article by article** and makes a comparison table.
- [#2712](https://github.com/receptron/mulmoterminal/pull/2712) ([#2710](https://github.com/receptron/mulmoterminal/issues/2710)) — a new task **summarizes** documents, every sentence backed by a checked quotation.
- [#2706](https://github.com/receptron/mulmoterminal/pull/2706) ([#2704](https://github.com/receptron/mulmoterminal/issues/2704)) — a build asks once before it copies what may be personal data from its source.
- [#2715](https://github.com/receptron/mulmoterminal/pull/2715) ([#2707](https://github.com/receptron/mulmoterminal/issues/2707)) — a build tells you when its source changed after it was copied.
- [#2686](https://github.com/receptron/mulmoterminal/pull/2686), [#2687](https://github.com/receptron/mulmoterminal/pull/2687), [#2690](https://github.com/receptron/mulmoterminal/pull/2690), [#2695](https://github.com/receptron/mulmoterminal/pull/2695) — Supabase base fixes from the from-collection dogfood run
  ([#2480](https://github.com/receptron/mulmoterminal/issues/2480)): an open policy the spec declared passes the linter, the skills' prose, the local stack restarts
  when its config changed, and a source action a must-have needs is built once.

### Tests

- [#2696](https://github.com/receptron/mulmoterminal/pull/2696) ([#2691](https://github.com/receptron/mulmoterminal/issues/2691)) — the dev-server spec's stub ends with its supervisor.

## mulmoterminal@7.2.0 — 2026-09-30

> **Setup guide:** [7.2.0 — Change settings in Settings instead of asking the agent](https://receptron.github.io/mulmoterminal/guide/en/v7.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v7.2.0.html))

Most of this release is [#2616](https://github.com/receptron/mulmoterminal/issues/2616): settings that only a skill could write now have a control in
Settings, lists are changed one entry at a time against the file on disk (so a change made elsewhere since
the page loaded is not overwritten), and more changes apply without a restart.

### Settings

- [#2632](https://github.com/receptron/mulmoterminal/pull/2632) ([#2617](https://github.com/receptron/mulmoterminal/issues/2617)) — **Default agent**, the header's **status colour** mode and **Playful effects** are selects /
  a checkbox in Settings.
- [#2640](https://github.com/receptron/mulmoterminal/pull/2640) ([#2618](https://github.com/receptron/mulmoterminal/issues/2618)) — **Header colour per status**: a background and text colour for working / done / needs input,
  with a live sample and **Back to the theme**.
- [#2649](https://github.com/receptron/mulmoterminal/pull/2649) ([#2620](https://github.com/receptron/mulmoterminal/issues/2620)) — **Custom agents** and **accounts** are added and removed in Settings → Models and backends.
- [#2665](https://github.com/receptron/mulmoterminal/pull/2665) ([#2621](https://github.com/receptron/mulmoterminal/issues/2621)) — **Backends (providers)** are added and removed there too; the form refuses a `/v1` base URL,
  a URL carrying credentials, a pasted key where the environment variable's name belongs, and a key-like model id.
- [#2668](https://github.com/receptron/mulmoterminal/pull/2668) ([#2619](https://github.com/receptron/mulmoterminal/issues/2619)) — **Keyboard shortcuts** are set by pressing the key (**Change** / **Clear** per action), saved
  as one keymap entry; a key that would clash is refused with the reason.
- [#2642](https://github.com/receptron/mulmoterminal/pull/2642) ([#2581](https://github.com/receptron/mulmoterminal/issues/2581)) — **Recommended keys** per platform, listed before they are added with one button.
- [#2657](https://github.com/receptron/mulmoterminal/pull/2657) ([#2650](https://github.com/receptron/mulmoterminal/issues/2650)) — a config write no longer drops `keymap` entries this version does not recognise.
- [#2672](https://github.com/receptron/mulmoterminal/pull/2672) ([#2622](https://github.com/receptron/mulmoterminal/issues/2622)) — the header's **chips**: add a built-in or your own, remove, move, back to the default set;
  open terminals update at once.
- [#2680](https://github.com/receptron/mulmoterminal/pull/2680) ([#2622](https://github.com/receptron/mulmoterminal/issues/2622)) — the header's **buttons**: add one that runs a command in a new cell or types text into the
  agent (icon and `when` optional), remove or move any top-level entry, back to the built-in button.
- [#2673](https://github.com/receptron/mulmoterminal/pull/2673) ([#2623](https://github.com/receptron/mulmoterminal/issues/2623)) — **Your own theme**: copy the theme in use and change its colours with a picker; a change is
  painted at once, kept on Save, and undone when Settings closes unsaved.
- [#2663](https://github.com/receptron/mulmoterminal/pull/2663) ([#2627](https://github.com/receptron/mulmoterminal/issues/2627)) — **Reload config file** re-reads `~/.mulmoterminal/config.json` without a restart, and refuses
  (keeping the running config) when the file does not parse or its keymap would stop the server.
- [#2645](https://github.com/receptron/mulmoterminal/pull/2645) ([#2626](https://github.com/receptron/mulmoterminal/issues/2626)) and [#2666](https://github.com/receptron/mulmoterminal/pull/2666) ([#2626](https://github.com/receptron/mulmoterminal/issues/2626)) — the work log, feed refresh and calendar sync switches, and the idle-session
  sweep cadence, apply without a restart.

### Files

- [#2659](https://github.com/receptron/mulmoterminal/pull/2659) ([#2624](https://github.com/receptron/mulmoterminal/issues/2624)) — saving `.mulmoterminal.json` / `.mulmoterminal.local.json` in the Files pane applies it at once
  and reports whether it is JSON and which keys did not take.
- [#2670](https://github.com/receptron/mulmoterminal/pull/2670) ([#2625](https://github.com/receptron/mulmoterminal/issues/2625)) — editing those files offers their keys and marks values the server would reject (new dependency
  `codemirror-json-schema`, loaded only for them).
- [#2676](https://github.com/receptron/mulmoterminal/pull/2676) ([#2624](https://github.com/receptron/mulmoterminal/issues/2624)) — Settings → Directory settings opens a directory's config in Files, or creates an empty one
  first. A write to a directory that is gone is now refused instead of landing in the default workspace.
- [#2637](https://github.com/receptron/mulmoterminal/pull/2637) ([#2578](https://github.com/receptron/mulmoterminal/issues/2578)) — **New file**, **New folder**, **Rename** and **Move to Trash** from the Files tree's row menu;
  [#2646](https://github.com/receptron/mulmoterminal/pull/2646) says how a trashed entry comes back on each OS.
- [#2629](https://github.com/receptron/mulmoterminal/pull/2629) ([#2577](https://github.com/receptron/mulmoterminal/issues/2577)) — a Markdown file's editor and Preview **side by side**, the Preview following the heading
  the editor is under.
- [#2613](https://github.com/receptron/mulmoterminal/pull/2613) ([#2579](https://github.com/receptron/mulmoterminal/issues/2579)) — code blocks in the Markdown Preview are **coloured** with the editor's grammars.
- [#2664](https://github.com/receptron/mulmoterminal/pull/2664) ([#2615](https://github.com/receptron/mulmoterminal/issues/2615)) — a Preview code block is **copied** from a dialog that shows the file's own text;
  [#2678](https://github.com/receptron/mulmoterminal/pull/2678) ([#2677](https://github.com/receptron/mulmoterminal/issues/2677)) renames the dialog's state type.
- [#2682](https://github.com/receptron/mulmoterminal/pull/2682) ([#2681](https://github.com/receptron/mulmoterminal/issues/2681)) — the Preview's copy buttons are renamed when the app's language changes.
- [#2662](https://github.com/receptron/mulmoterminal/pull/2662) ([#2655](https://github.com/receptron/mulmoterminal/issues/2655)) — the `files-*` shortcuts and the palette's `/` and `#` work on the full-screen Files view.

### One name per operation

- [#2614](https://github.com/receptron/mulmoterminal/pull/2614) ([#2611](https://github.com/receptron/mulmoterminal/issues/2611)), [#2636](https://github.com/receptron/mulmoterminal/pull/2636) ([#2635](https://github.com/receptron/mulmoterminal/issues/2635)), [#2656](https://github.com/receptron/mulmoterminal/pull/2656) ([#2653](https://github.com/receptron/mulmoterminal/issues/2653)) — the cell's operations (files, prompts, transcript,
  timeline, tools, canvas, collections, talk, park, copy code, insert path, reveal, voice, diff, note, …) each have
  one name that works as a header button (`run: "action"`), a `keymap` shortcut and a command-palette row.
- [#2648](https://github.com/receptron/mulmoterminal/pull/2648) ([#2639](https://github.com/receptron/mulmoterminal/issues/2639)) and [#2660](https://github.com/receptron/mulmoterminal/pull/2660) ([#2654](https://github.com/receptron/mulmoterminal/issues/2654)) — the toolbar's operations and the grid's page tabs get the same.
- [#2630](https://github.com/receptron/mulmoterminal/pull/2630) ([#2603](https://github.com/receptron/mulmoterminal/issues/2603)) — a **+** on a terminal's second header row opens the launch panel on its directory.

### Command line

- [#2684](https://github.com/receptron/mulmoterminal/pull/2684) ([#2683](https://github.com/receptron/mulmoterminal/issues/2683)) — `mulmoterminal stop --port <port>` stops only the server on that port, and a
  second server's banner names that command.

### Remote server (experimental)

- [#2671](https://github.com/receptron/mulmoterminal/pull/2671) ([#2669](https://github.com/receptron/mulmoterminal/issues/2669)) — run the server on another machine over an SSH tunnel; the launcher prints the tunnel command
  when started inside an SSH login, and a new guide page covers the setup.
- [#2675](https://github.com/receptron/mulmoterminal/pull/2675) ([#2669](https://github.com/receptron/mulmoterminal/issues/2669)) — `remoteServer: true` withholds what would act on the server's own screen (file dialogs,
  reveal) and always uploads a dropped file. Off by default.

### What's new

- [#2661](https://github.com/receptron/mulmoterminal/pull/2661) ([#2647](https://github.com/receptron/mulmoterminal/issues/2647)) — after an upgrade, a **What's new** dialog shows the dated setup guide of every version since
  the one last seen, in Japanese or English. Each dated guide now sorts its content under New features / What looks
  different / Under the hood and mentions every PR the changelog lists.

### Blueprints

- [#2589](https://github.com/receptron/mulmoterminal/pull/2589) ([#2555](https://github.com/receptron/mulmoterminal/issues/2555)) — a **Supabase** base (Postgres, row level security, Vue served from Cloudflare);
  [#2679](https://github.com/receptron/mulmoterminal/pull/2679) ([#2555](https://github.com/receptron/mulmoterminal/issues/2555)) adds from-collection on it (records to Postgres, files to Storage).
- [#2628](https://github.com/receptron/mulmoterminal/pull/2628) — a build can be **put away** from the list and brought back; nothing is deleted.
- [#2638](https://github.com/receptron/mulmoterminal/pull/2638) — the agent writes reports and questions in the language of the person's screen;
  [#2633](https://github.com/receptron/mulmoterminal/pull/2633) quotes an English document's headings in English.
- [#2685](https://github.com/receptron/mulmoterminal/pull/2685) and [#2688](https://github.com/receptron/mulmoterminal/pull/2688) ([#2643](https://github.com/receptron/mulmoterminal/issues/2643)) — polish reads a document for what its kind needs (a
  catalog of viewpoints per genre, with a checked record of the reading), and two examples polish a report and a blog
  post as their kind.
- [#2652](https://github.com/receptron/mulmoterminal/pull/2652) ([#2643](https://github.com/receptron/mulmoterminal/issues/2643)) — polish measures a document as the kind the person names; [#2667](https://github.com/receptron/mulmoterminal/pull/2667) lets polish end when
  there is nothing to polish; [#2644](https://github.com/receptron/mulmoterminal/pull/2644) moves the document packs to chaffjs 0.15.
- [#2572](https://github.com/receptron/mulmoterminal/pull/2572) — a page-render check no longer fails on its own clean-up.

### Tests

- [#2658](https://github.com/receptron/mulmoterminal/pull/2658) ([#2609](https://github.com/receptron/mulmoterminal/issues/2609)) — the dev-server spec no longer leaves its stub backend running.

## mulmoterminal@7.1.0 — 2026-09-30

> **Setup guide:** [7.1.0 — The Files pane keeps history, outlines Markdown and points the agent at lines](https://receptron.github.io/mulmoterminal/guide/en/v7.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v7.1.0.html))

### Files pane

- [#2591](https://github.com/receptron/mulmoterminal/pull/2591) ([#2574](https://github.com/receptron/mulmoterminal/issues/2574)) — the pane's kept copies of a file (on open, before an overwrite, and a buffer a
  conflict reload discards) are listed newest first under **History**. **Compare** marks the changes against
  that version instead of HEAD, with the removed lines shown; **Restore** puts it in the editor as an undoable
  edit, and saving keeps the replaced text as a version too.
- [#2600](https://github.com/receptron/mulmoterminal/pull/2600) ([#2576](https://github.com/receptron/mulmoterminal/issues/2576)) — an **Outline** of a Markdown file's headings, indented by level, with the current one
  marked; picking one goes to the line in the editor or the heading in the Preview.
- [#2564](https://github.com/receptron/mulmoterminal/pull/2564) ([#2559](https://github.com/receptron/mulmoterminal/issues/2559)) — a `.csv` / `.tsv` has a **Preview** drawn as a table in the app's colours.
  [#2568](https://github.com/receptron/mulmoterminal/pull/2568) adds the docs notes.
- [#2593](https://github.com/receptron/mulmoterminal/pull/2593) ([#2575](https://github.com/receptron/mulmoterminal/issues/2575)) — **@** in the header types `@path#L12-18` (or `#L12`, or the bare path) at the cell's
  prompt, unsent, after saving unsaved edits; also the keymap action `files-insert-selection`.
- [#2553](https://github.com/receptron/mulmoterminal/pull/2553) ([#2515](https://github.com/receptron/mulmoterminal/issues/2515)) — the Markdown Preview carries a per-document token, and the pane drops messages
  without it, so a Markdown file that navigates its own frame can no longer speak as the preview.

### Terminal links

- [#2586](https://github.com/receptron/mulmoterminal/pull/2586) ([#2573](https://github.com/receptron/mulmoterminal/issues/2573)) — `path:line`, `path:line:col` and tsc's `path(line,col)` are one link, and the file
  opens with the caret there.
- [#2562](https://github.com/receptron/mulmoterminal/pull/2562) ([#2560](https://github.com/receptron/mulmoterminal/issues/2560)) — with no Files pane up, a clicked `.html` path opens the rendered page, not its source.

### Keys and the top bar

- [#2604](https://github.com/receptron/mulmoterminal/pull/2604) ([#2580](https://github.com/receptron/mulmoterminal/issues/2580)) — the `focus-mode` action goes full screen and, where the browser has Keyboard Lock,
  hands `Cmd`/`Ctrl`+`W`/`T`/`N` to the keymap; a note says whether the keys were handed over.
- [#2601](https://github.com/receptron/mulmoterminal/pull/2601) ([#2582](https://github.com/receptron/mulmoterminal/issues/2582)) — Settings marks a binding the browser keeps on this platform as **never fires** and names
  those keys; the startup check warns about them.
- [#2571](https://github.com/receptron/mulmoterminal/pull/2571) ([#2569](https://github.com/receptron/mulmoterminal/issues/2569)) — an opt-in search box in the middle of the top bar (`paletteSearchBox`, Settings →
  Grid header read-outs) opens the command palette; off by default.

### Blueprints

- [#2556](https://github.com/receptron/mulmoterminal/pull/2556) ([#2480](https://github.com/receptron/mulmoterminal/issues/2480)) — a Cloudflare base: a Worker serves the API and the Vue screen, D1 holds the data,
  checked with `wrangler dev` before publishing.
- [#2566](https://github.com/receptron/mulmoterminal/pull/2566) ([#2555](https://github.com/receptron/mulmoterminal/issues/2555)) — **From a collection** runs on Cloudflare, moving records into D1 and files into R2.
- [#2607](https://github.com/receptron/mulmoterminal/pull/2607) — the build list groups builds: waiting for you, in progress, done. [#2608](https://github.com/receptron/mulmoterminal/pull/2608) documents it (refs [#2606](https://github.com/receptron/mulmoterminal/issues/2606)).
- [#2599](https://github.com/receptron/mulmoterminal/pull/2599) ([#2598](https://github.com/receptron/mulmoterminal/issues/2598)) — the facts view writes `$320` and `(Thursday)` for an English document.
- [#2597](https://github.com/receptron/mulmoterminal/pull/2597) ([#2596](https://github.com/receptron/mulmoterminal/issues/2596)) — a weekday mismatch records the actual weekday in the document's language.
- [#2595](https://github.com/receptron/mulmoterminal/pull/2595) — a time range with AM/PM once keeps both times.
- [#2565](https://github.com/receptron/mulmoterminal/pull/2565) ([#2563](https://github.com/receptron/mulmoterminal/issues/2563)) — a total's difference is stated the right way round.
- [#2592](https://github.com/receptron/mulmoterminal/pull/2592) — an answer about a contract names the paragraph the way the contract does.
- [#2605](https://github.com/receptron/mulmoterminal/pull/2605) — every rule a style turns on is proven to fire.
- [#2558](https://github.com/receptron/mulmoterminal/pull/2558) ([#2557](https://github.com/receptron/mulmoterminal/issues/2557)) — the document packs run chaff 0.14.
- [#2570](https://github.com/receptron/mulmoterminal/pull/2570) — the new-build form opens on the documents base whatever order the disk lists the packs in.
- [#2587](https://github.com/receptron/mulmoterminal/pull/2587) — a form kept while trusting a folder survives a reload.
- [#2561](https://github.com/receptron/mulmoterminal/pull/2561) — builds keep TypeScript 6, which the actions check needs.
- [#2584](https://github.com/receptron/mulmoterminal/pull/2584) — the Firebase manifest is formatted.

## mulmoterminal@7.0.0 — 2026-09-29

> **Setup guide:** [7.0.0 — What changed in the Files pane, and a command palette that learns what you use](https://receptron.github.io/mulmoterminal/guide/en/v7.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v7.0.0.html))

### Files pane

- [#2536](https://github.com/receptron/mulmoterminal/pull/2536) ([#2496](https://github.com/receptron/mulmoterminal/issues/2496)) — the tree shows what git sees: a tint and a letter on a changed file
  (`M` modified amber; `A` added, `U` untracked, `R` renamed green) and an amber dot on a folder holding
  a change. Read by `GET /api/files/browse/git-status` (`git status --porcelain=v1 -z` from the pane's
  root), on tree load and reload, when the open file's version moves, and every 30 s while the page is
  visible; a stale answer is dropped.
- [#2548](https://github.com/receptron/mulmoterminal/pull/2548) ([#2497](https://github.com/receptron/mulmoterminal/issues/2497)) — the editor marks what changed since HEAD, as VS Code's gutter does: a green
  bar for new lines, amber for changed ones, a notch where lines were removed, kept current as you type.
  **Changes** in the pane's header shows the removed lines in place as a unified diff. HEAD's text comes
  from `GET /api/files/browse/head` under the text route's containment and byte cap. Adds
  `@codemirror/merge`.
- [#2522](https://github.com/receptron/mulmoterminal/pull/2522) ([#2495](https://github.com/receptron/mulmoterminal/issues/2495)) — the tree follows the tab in front: its folders open and its row comes into
  view (not while a remembered pane is being restored).
- [#2531](https://github.com/receptron/mulmoterminal/pull/2531) — the tree | editor split has a draggable separator (also arrow keys / Home / End), its
  width remembered; a name cut off in the tree shows in full on hover. The default width is now 240px.

### Command palette ([#2411](https://github.com/receptron/mulmoterminal/issues/2411), step 6 and 7)

- [#2519](https://github.com/receptron/mulmoterminal/pull/2519) ([#2517](https://github.com/receptron/mulmoterminal/issues/2517)) — the open PRs and Issues of the repos set for the GitHub view, opened in a
  new tab. The list (`/api/prs`, `/api/issues`) is kept for a few minutes per repo list; only `https://`
  items with a positive number get a row; keys carry the kind (a GitLab repo numbers merge requests and
  issues apart).
- [#2526](https://github.com/receptron/mulmoterminal/pull/2526) ([#2523](https://github.com/receptron/mulmoterminal/issues/2523)) — the acting terminal's recent prompts (the Prompts pane's window), newest
  first; a pick brings that terminal forward and inserts the prompt unsent. The row carries the terminal
  it was read from. `readPrompt` moved to `common/promptHistory.ts`.
- [#2535](https://github.com/receptron/mulmoterminal/pull/2535) ([#2533](https://github.com/receptron/mulmoterminal/issues/2533)) — frecency: rows picked often and recently rank first among equal matches
  (and with nothing typed), never above a better match. Per browser (`mt-palette-frecency`), recorded
  once a pick has run, and only for an allowlist of kinds whose key names the same row everywhere.
- [#2544](https://github.com/receptron/mulmoterminal/pull/2544) ([#2540](https://github.com/receptron/mulmoterminal/issues/2540)) — `paletteAliases` and `paletteFavorites` in the global config: an exact
  alias puts its row first, favorites come first with nothing typed. Sanitized the same way on both sides
  (one alias per spelling, capped). Documented, with every writable row key, in the `mulmoterminal-keys`
  skill.
- [#2549](https://github.com/receptron/mulmoterminal/pull/2549) ([#2546](https://github.com/receptron/mulmoterminal/issues/2546)) — **Tab** opens a second panel on the selected row: Run, Add to / Remove from
  favorites, Copy its key. A favorite is added or removed one entry at a time against the file
  (`POST /api/config/palette-favorites`, under the config lock), so entries added elsewhere are kept; the
  read-modify-write is now shared with the saved-directory routes, and every such write tells the
  collection watchers when it takes up directories another instance added.

### Terminal header

- [#2525](https://github.com/receptron/mulmoterminal/pull/2525) ([#2524](https://github.com/receptron/mulmoterminal/issues/2524)) — the Run / Skill / Mulmo dropdowns in a session cell's second header row open
  under their button, kept inside the window, instead of being cut off near the cell's right edge. A
  scroll inside an anchored menu no longer closes it.

### Blueprints

- [#2516](https://github.com/receptron/mulmoterminal/pull/2516) ([#2480](https://github.com/receptron/mulmoterminal/issues/2480), stage 2) — a build from a collection can copy its records and the files
  they point at, and move them into the local app, checked by machine against the source. The records
  question has no default.
- [#2530](https://github.com/receptron/mulmoterminal/pull/2530) ([#2480](https://github.com/receptron/mulmoterminal/issues/2480), stage 3) — `from-collection` runs on the Firebase base: records to
  Firestore and files to Cloud Storage, into the emulators, then into production after a second approval,
  with the person's own Application Default Credentials.
- [#2537](https://github.com/receptron/mulmoterminal/pull/2537) ([#2480](https://github.com/receptron/mulmoterminal/issues/2480), stage 4) — a shared app (a folder with `app.json` and shared collections)
  can be the source, whole; its declaration of who may do what is carried into the spec.
- [#2520](https://github.com/receptron/mulmoterminal/pull/2520) — a later step hears what the person decided in an earlier one (and earlier rounds of a
  repeating step), ahead of `answers.json`.
- [#2539](https://github.com/receptron/mulmoterminal/pull/2539), [#2550](https://github.com/receptron/mulmoterminal/pull/2550) — answers, reviews and verify reports name a place the way the document does
  (a section's label or heading) instead of chaff's address.
- [#2527](https://github.com/receptron/mulmoterminal/pull/2527) ([#2510](https://github.com/receptron/mulmoterminal/issues/2510)) — a build does not start in, or write through, a `.blueprint` that is a link.
- [#2529](https://github.com/receptron/mulmoterminal/pull/2529) ([#2528](https://github.com/receptron/mulmoterminal/issues/2528)) — the guide says which language the screen and the packs use.
- [#2543](https://github.com/receptron/mulmoterminal/pull/2543) ([#2541](https://github.com/receptron/mulmoterminal/issues/2541)) — the document packs run chaffjs 0.13.

### Dependencies

- [#2538](https://github.com/receptron/mulmoterminal/pull/2538) — dependency updates.

## mulmoterminal@6.8.0 — 2026-09-29

> **Setup guide:** [6.8.0 — Tabs and HTML previews in the Files pane, and a command palette that reaches everything](https://receptron.github.io/mulmoterminal/guide/en/v6.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.8.0.html))

### Files pane: tabs and previews ([#2267](https://github.com/receptron/mulmoterminal/issues/2267), [#2268](https://github.com/receptron/mulmoterminal/issues/2268), [#2269](https://github.com/receptron/mulmoterminal/issues/2269); part of [#2257](https://github.com/receptron/mulmoterminal/issues/2257))

- [#2451](https://github.com/receptron/mulmoterminal/pull/2451) ([#2267](https://github.com/receptron/mulmoterminal/issues/2267), step 1 of 3) — the pane remembers a list of tabs
  with one in front, per cell in memory and per directory in `localStorage`, instead of one open file.
  Nothing on screen changes yet; a state written by an earlier version is read as a single tab.
- [#2461](https://github.com/receptron/mulmoterminal/pull/2461) ([#2267](https://github.com/receptron/mulmoterminal/issues/2267), step 2) — the pane opens several files as tabs. A plain click in the
  tree still replaces the file in front; Cmd+click (Ctrl+click off macOS) or the row menu's **Open in
  a new tab** adds one. The strip appears from two tabs, in the collection chat strip's look. A path
  that already has a tab goes to it from every entrance (tree, finder, search, a path clicked in the
  terminal, restore). Switching saves the tab being left, and each tab keeps its own mode, caret and
  scroll. Close with ×, middle click or Delete; ←/→/Home/End move between tabs. Two files with the
  same name are labelled with their parent folder.
- [#2481](https://github.com/receptron/mulmoterminal/pull/2481) ([#2267](https://github.com/receptron/mulmoterminal/issues/2267), step 3, completing it) — three keymap actions, `files-tab-close`,
  `files-tab-next` and `files-tab-prev`, unbound by default. They act on the pane beside the enlarged
  terminal, never open it, and are listed in the command palette ("Needs the Files pane open" while
  it is closed). `files-tab-close` also closes the last tab, which the strip cannot.
- [#2489](https://github.com/receptron/mulmoterminal/pull/2489) ([#2268](https://github.com/receptron/mulmoterminal/issues/2268)) — a relative link in the Markdown preview (`./b.md`) opens in a new tab
  of the pane, in Preview when it is Markdown, instead of following the frame to a 404. A leading `/`
  means the pane's root; a link above the pane's folder is reported in the pane rather than opened.
- [#2506](https://github.com/receptron/mulmoterminal/pull/2506) ([#2269](https://github.com/receptron/mulmoterminal/issues/2269)) — HTML pages and images show in the pane instead of leaving for a
  browser tab. `.html` gets a Preview under presentHtml's CSP (no fetch; images beside it load, a
  relative stylesheet or script does not), `.svg` previews as a picture, and PNG / JPEG / GIF / WebP
  show as the image, including ones over the edit size cap. A path to one clicked in the terminal
  opens in the pane when it is up. Bytes are served only from the raw route's authorised bases, so
  nothing new is reachable. The Markdown preview's message wire now listens only to a Markdown frame;
  a gap that predates this is filed as [#2515](https://github.com/receptron/mulmoterminal/issues/2515).

### Command palette reaches everything ([#2411](https://github.com/receptron/mulmoterminal/issues/2411))

- [#2444](https://github.com/receptron/mulmoterminal/pull/2444) ([#2441](https://github.com/receptron/mulmoterminal/issues/2441)) — the app's screens (Terminals, Collections, Feeds, Accounting, Files,
  Wiki, PRs & Issues, Rooms, Blueprints, Worklog) are rows, and picking one goes there from any screen.
  The `command-palette` key now works on every screen, not only the grid (single keys; a two-key
  sequence still works on the grid only).
- [#2448](https://github.com/receptron/mulmoterminal/pull/2448) ([#2446](https://github.com/receptron/mulmoterminal/issues/2446)) — the grid's terminals are rows, found by part of their path, memo
  or summary; picking one goes to it the way `next-attention` does.
- [#2453](https://github.com/receptron/mulmoterminal/pull/2453) ([#2450](https://github.com/receptron/mulmoterminal/issues/2450)) — each Settings section is a row that opens Settings on it.
- [#2456](https://github.com/receptron/mulmoterminal/pull/2456) ([#2455](https://github.com/receptron/mulmoterminal/issues/2455)) — switch the theme, the app's language and the sound in place; the
  current value says "Current". The palette's strings move to `src/i18n/commandPalette/`.
- [#2459](https://github.com/receptron/mulmoterminal/pull/2459) ([#2458](https://github.com/receptron/mulmoterminal/issues/2458)) — switch the enlarged view (roster or thumbnail strip) and the cell
  order, through the grid's own toggles.
- [#2464](https://github.com/receptron/mulmoterminal/pull/2464) ([#2462](https://github.com/receptron/mulmoterminal/issues/2462)) — a leading `>` narrows to actions, `@` to terminals, and `?` lists
  the symbols.
- [#2468](https://github.com/receptron/mulmoterminal/pull/2468) ([#2465](https://github.com/receptron/mulmoterminal/issues/2465)) — a new `commands` key in `config.json` and `.mulmoterminal.json`,
  written exactly like `buttons` but listed only in the palette; the palette also runs the acting
  terminal's header buttons. A command whose id a button already has is dropped.
- [#2476](https://github.com/receptron/mulmoterminal/pull/2476) ([#2471](https://github.com/receptron/mulmoterminal/issues/2471)) — every collection's collection-level actions are rows ("Invoices:
  Summarise") and start what the collection's button would, through a new lightweight
  `GET /api/collections/actions` (a deliberate divergence from MulmoClaude, whose `/detail` carries
  every record).
- [#2485](https://github.com/receptron/mulmoterminal/pull/2485) ([#2484](https://github.com/receptron/mulmoterminal/issues/2484)) — "New terminal: <dir>" for the workspace and each recent directory,
  opening the default agent (Claude when the default is a custom agent); disabled while the grid is
  full.
- [#2492](https://github.com/receptron/mulmoterminal/pull/2492) ([#2487](https://github.com/receptron/mulmoterminal/issues/2487)) — "Start <agent> here" for each Agent Picker option (custom agents and
  Shell included) and "Launch: <label>" for each `launchers` entry, in the acting terminal's directory
  (or the workspace) and placed next to it, built with the launch panel's own builders.
- [#2499](https://github.com/receptron/mulmoterminal/pull/2499) ([#2498](https://github.com/receptron/mulmoterminal/issues/2498)) — "Resume: <title>" for each past conversation of that directory; one
  already open in the grid or held elsewhere is left out, and the list is re-read before resuming.
- [#2504](https://github.com/receptron/mulmoterminal/pull/2504) ([#2503](https://github.com/receptron/mulmoterminal/issues/2503)) — each Wiki page is a row ("Wiki: <title>"), found by title, slug,
  description or tags.
- [#2513](https://github.com/receptron/mulmoterminal/pull/2513) ([#2512](https://github.com/receptron/mulmoterminal/issues/2512)) — `/text` opens the Files pane's find-by-name panel with `text`
  already typed, and `#text` opens search in files and runs it. The palette hands over to the panels
  that already exist rather than searching itself; each row is disabled for the same reasons as
  `files-find` / `files-search`, and `?` lists both symbols.

### Tooltips in every UI language ([#2408](https://github.com/receptron/mulmoterminal/issues/2408), concluded)

- [#2433](https://github.com/receptron/mulmoterminal/pull/2433) — the toolbar's tips and `aria-label`s (buttons, notifications, remote host, load gauge,
  sound and star buttons, grid-status strip) go through i18n in all five languages (part 4a).
- [#2435](https://github.com/receptron/mulmoterminal/pull/2435) — the rate-limit gauge's hover, label and notes too (part 4b, closing [#2408](https://github.com/receptron/mulmoterminal/issues/2408)); Settings,
  the config guide and the README now say what is translated.

### Blueprints: documents

- [#2434](https://github.com/receptron/mulmoterminal/pull/2434) ([#2431](https://github.com/receptron/mulmoterminal/issues/2431)) — a document build's review gate lists what to read (a step's new
  `reads`) and opens it in the file view, instead of asking for a specification document builds do not
  write.
- [#2443](https://github.com/receptron/mulmoterminal/pull/2443) ([#2439](https://github.com/receptron/mulmoterminal/issues/2439)) — the review and verify gates read a plain-text view of the findings
  (`.blueprint/findings.txt`) and facts (`.blueprint/facts.txt`), not their JSON. Plain text so a
  quotation from someone else's document is shown, never rendered.
- [#2449](https://github.com/receptron/mulmoterminal/pull/2449) ([#2439](https://github.com/receptron/mulmoterminal/issues/2439)) — the same for the outline (`outline.txt`), the gathered model texts
  (`sources.txt`) and the polish list (`polish.txt`).
- [#2447](https://github.com/receptron/mulmoterminal/pull/2447) ([#2445](https://github.com/receptron/mulmoterminal/issues/2445)) — document packs run `chaffjs@0.11`.
- [#2454](https://github.com/receptron/mulmoterminal/pull/2454) ([#2452](https://github.com/receptron/mulmoterminal/issues/2452)) — the build list names what each build makes (the usecase's title), so
  builds in one folder can be told apart.
- [#2491](https://github.com/receptron/mulmoterminal/pull/2491) ([#2490](https://github.com/receptron/mulmoterminal/issues/2490)) — a review gate names the step the approval lets start, since the gate
  stands before it.
- [#2486](https://github.com/receptron/mulmoterminal/pull/2486) ([#2482](https://github.com/receptron/mulmoterminal/issues/2482)) — a next step can carry the finished build's own answers (`carry` in a
  manifest's `next`); write → polish carries the style. Answers the next form cannot take are left
  blank rather than refused at Start.
- [#2500](https://github.com/receptron/mulmoterminal/pull/2500) ([#2493](https://github.com/receptron/mulmoterminal/issues/2493)) — a next step can take the files the finished build wrote
  (`changedFilesTo`); write → polish fills in the documents to polish.
- [#2508](https://github.com/receptron/mulmoterminal/pull/2508) ([#2507](https://github.com/receptron/mulmoterminal/issues/2507)) — a question can carry a `default` the form fills in, and the server
  fills it into a required question left out; polish's file limit and refactor's change limit get one.
- [#2511](https://github.com/receptron/mulmoterminal/pull/2511) ([#2509](https://github.com/receptron/mulmoterminal/issues/2509)) — polishing after writing also follows the house guide (`STYLE.md`),
  since chaff has nothing left to find in a document just written; the scope question is asked only
  for "this folder's style".
- [#2436](https://github.com/receptron/mulmoterminal/pull/2436) — the guide (en/ja) lists the document kinds, and says how to pick files and what to
  read at a gate.

### Blueprints: the new-build form

- [#2460](https://github.com/receptron/mulmoterminal/pull/2460) ([#2457](https://github.com/receptron/mulmoterminal/issues/2457)) — the project folder field offers the folders of earlier builds and the
  saved `cwdPresets` (`GET /api/blueprints/known-folders`); typing still works.
- [#2467](https://github.com/receptron/mulmoterminal/pull/2467) ([#2463](https://github.com/receptron/mulmoterminal/issues/2463)) — a Start refused for an untrusted folder offers **Open Claude Code
  here** in the folder whose trust counts, and the form keeps what was filled in for when you return.
- [#2470](https://github.com/receptron/mulmoterminal/pull/2470) ([#2469](https://github.com/receptron/mulmoterminal/issues/2469)) — the same button on the run view of a build that stopped partway for
  an untrusted folder.
- [#2473](https://github.com/receptron/mulmoterminal/pull/2473) ([#2472](https://github.com/receptron/mulmoterminal/issues/2472)) — the example cards tile across the pane instead of stacking one per
  row.
- [#2475](https://github.com/receptron/mulmoterminal/pull/2475) ([#2474](https://github.com/receptron/mulmoterminal/issues/2474)) — a form that opens filled in scrolls to the filled part.

### Blueprints: web bases

- [#2488](https://github.com/receptron/mulmoterminal/pull/2488) ([#2478](https://github.com/receptron/mulmoterminal/issues/2478)) — `local` and `firebase` end with a **Security review** step (OWASP Top
  10:2025), closed by a check rather than the agent's word: on local it starts the built app and
  requires a foreign `Host`, a cross-origin POST and a malformed body to be refused, the security
  headers, the security tests and a clean `yarn audit`; on firebase it checks the rules, headers,
  keys, audits and emulator test, and redeploys dev.
- [#2494](https://github.com/receptron/mulmoterminal/pull/2494) ([#2479](https://github.com/receptron/mulmoterminal/issues/2479)) — a web build ends with `.blueprint/start-here.md` (how to start it, a
  checklist per must-have, where the data is), shown first on the finished screen. A base may now name
  a `report`; the report section sits above next steps and changed files for every usecase.

### Blueprints: from a collection ([#2480](https://github.com/receptron/mulmoterminal/issues/2480))

- [#2501](https://github.com/receptron/mulmoterminal/pull/2501) — design only: `plans/feat-blueprint-from-collection.md`, turning a collection or a shared
  app into a codebase the person owns.
- [#2505](https://github.com/receptron/mulmoterminal/pull/2505) ([#2502](https://github.com/receptron/mulmoterminal/issues/2502)) — stage 1: a new usecase, **コレクションからアプリにする**, builds a local
  app from a workspace collection's shape. Start copies the collection and every collection it links to
  into `.blueprint/source/`; the spec check requires every field, view and action key to appear in the
  spec. Records are not copied yet, and shared-app collections cannot be picked yet.

### Shared apps

- [#2442](https://github.com/receptron/mulmoterminal/pull/2442) ([#1964](https://github.com/receptron/mulmoterminal/issues/1964)) — a publish that would take people off the live roster names them and
  stops; `confirmRemovals: true` goes past that and nothing else. `check` names the same people, and a
  successful publish lists who was removed.

### CLI

- [#2483](https://github.com/receptron/mulmoterminal/pull/2483) ([#2477](https://github.com/receptron/mulmoterminal/issues/2477)) — `npx mulmoterminal init` compares Node with the latest LTS of the same
  major and Claude Code with its npm `stable` release, and prints how to update when either is behind.
  Offline it says it could not check and carries on. A normal launch does not load the check.

### Remote host

- [#2440](https://github.com/receptron/mulmoterminal/pull/2440) ([#2358](https://github.com/receptron/mulmoterminal/issues/2358)) — `listSkills` takes an optional `sessionId`; for a claude session it
  returns that directory's skills plus every enabled plugin's as `plugin:skill`. mulmoserver does not
  send it yet.

### Fixes

- [#2438](https://github.com/receptron/mulmoterminal/pull/2438) ([#2437](https://github.com/receptron/mulmoterminal/issues/2437)) — the roster row menu's hovered item is readable in Daylight and Solarized
  Light (it used a fixed dark hover colour); a new spec rejects a fixed background under the theme's
  text colour anywhere in `src`.
- [#2432](https://github.com/receptron/mulmoterminal/pull/2432) ([#2124](https://github.com/receptron/mulmoterminal/issues/2124)) — the live reply is re-read from Claude's transcript only for a claude
  session, so a codex session can never be given a claude reply.

## mulmoterminal@6.7.0 — 2026-09-29

> **Setup guide:** [6.7.0 — Talk from the Tools menu, move terminals from the keyboard](https://receptron.github.io/mulmoterminal/guide/en/v6.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.7.0.html))

### Cell header and menus ([#2311](https://github.com/receptron/mulmoterminal/issues/2311), concluded)

The last three decisions from the header proposal. [#2311](https://github.com/receptron/mulmoterminal/issues/2311) is closed; the command palette's reach
continues in [#2411](https://github.com/receptron/mulmoterminal/issues/2411).

- [#2407](https://github.com/receptron/mulmoterminal/pull/2407) ([#2406](https://github.com/receptron/mulmoterminal/issues/2406)) — set aside draws a person asleep (`hotel`) instead of a crescent moon, on the
  cell header and in the roster / thumbnail ⋮ menu.
- [#2410](https://github.com/receptron/mulmoterminal/pull/2410) ([#2409](https://github.com/receptron/mulmoterminal/issues/2409)) — two keymap actions, `terminal-move-prev` / `terminal-move-next`, move the
  enlarged terminal (or, with nothing enlarged, the one holding the cursor) one place; they are listed in
  the command palette. Manual order only: in auto or priority order a bound single key falls through to
  the terminal or a same-key `send`, and the palette row says why. Nothing is bound by default.
- [#2426](https://github.com/receptron/mulmoterminal/pull/2426) ([#2421](https://github.com/receptron/mulmoterminal/issues/2421)) — *Talk to another terminal…* moves from the `forum` button on row 2 into the
  cell's **Tools** menu, above Restart. The row shows only while another terminal is open; the panel it
  opens is unchanged.

### Tooltips in every UI language ([#2408](https://github.com/receptron/mulmoterminal/issues/2408))

- [#2414](https://github.com/receptron/mulmoterminal/pull/2414) — a cell's tooltips and `aria-label`s go through i18n in all five languages (part 1 of 4).
- [#2420](https://github.com/receptron/mulmoterminal/pull/2420) — the launch form's too: directory chips, agent picker, worktree rows, resumable sessions
  (part 2 of 4).
- [#2425](https://github.com/receptron/mulmoterminal/pull/2425) — the side panes' too (part 3a).
- [#2430](https://github.com/receptron/mulmoterminal/pull/2430) — the full-screen overlays' (collections, accounting, GitHub, rooms, wiki, shared-app
  preview and access), the run / skill / deck / round-table menus, and the model / account /
  launch-panel controls (part 3b).

### Blueprints

- [#2404](https://github.com/receptron/mulmoterminal/pull/2404) ([#2403](https://github.com/receptron/mulmoterminal/issues/2403)) — a project folder may start with `~`, as the guide writes it.
- [#2415](https://github.com/receptron/mulmoterminal/pull/2415) — a finished document build offers the next step in the same folder (style → write /
  polish, write → polish), opening the new-build form already filled in.
- [#2417](https://github.com/receptron/mulmoterminal/pull/2417) ([#2416](https://github.com/receptron/mulmoterminal/issues/2416)) — the entry points say documents as well as apps, and an empty list says how
  to begin.
- [#2419](https://github.com/receptron/mulmoterminal/pull/2419) ([#2418](https://github.com/receptron/mulmoterminal/issues/2418)) — *Start from an example* groups the examples under the base they are built on.
- [#2424](https://github.com/receptron/mulmoterminal/pull/2424) ([#2422](https://github.com/receptron/mulmoterminal/issues/2422)) — questions answered one item per line get a multi-line field that keeps the
  lines (`lines: true` on a text question).
- [#2428](https://github.com/receptron/mulmoterminal/pull/2428) ([#2427](https://github.com/receptron/mulmoterminal/issues/2427)) — a question whose lines are files in the folder gets **Pick from the
  folder**: a list of the folder's files to add or remove with a click (`pick: "files"` in a pack).

### Fixes

- [#2423](https://github.com/receptron/mulmoterminal/pull/2423) ([#2401](https://github.com/receptron/mulmoterminal/issues/2401)) — a program run in a direct (non-tmux) pty that ignores SIGHUP is sent
  SIGKILL after a grace, so closing a cell, a command cell's socket or the rate-limit probe cannot
  leave it running.

### Docs and tests

- [#2405](https://github.com/receptron/mulmoterminal/pull/2405) — the guide site declares `hreflang` on every page, emits breadcrumb structured data, and
  no longer writes an empty `twitter:site`.
- [#2412](https://github.com/receptron/mulmoterminal/pull/2412) — the `repo.json` spec gains an *Implementations* section now that Repomon reads it too.
- [#2402](https://github.com/receptron/mulmoterminal/pull/2402) ([#2401](https://github.com/receptron/mulmoterminal/issues/2401)) — `pty-live-write`'s teardown escalates to SIGKILL and records why a shell
  outlived SIGHUP.

## mulmoterminal@6.6.0 — 2026-09-29

> **Setup guide:** [6.6.0 — A tidier cell header, and document blueprints](https://receptron.github.io/mulmoterminal/guide/en/v6.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.6.0.html))

### Cell header and menus ([#2311](https://github.com/receptron/mulmoterminal/issues/2311))

A contributor's proposal to reorganise the header, menus and icons, taken one decision at a time:
a tiled cell carries fewer icons, each one says what it is, and look-alike entry points are merged.

- [#2316](https://github.com/receptron/mulmoterminal/pull/2316), [#2317](https://github.com/receptron/mulmoterminal/pull/2317) — every icon's tooltip shows at once on hover: the header
  surfaces first, then every remaining `title`, through one `data-tip` listener that opens the
  shared hover tip, rather than the browser's delayed native tooltip.
- [#2319](https://github.com/receptron/mulmoterminal/pull/2319) ([#2318](https://github.com/receptron/mulmoterminal/issues/2318)) — the toolbar leaves out entries for features that are not set up:
  Pull requests until a repository is configured, Rooms until a room exists, Worklog while it is off.
- [#2325](https://github.com/receptron/mulmoterminal/pull/2325) — the cell's GitHub pane is removed; the path menu carries the repository's pages.
- [#2327](https://github.com/receptron/mulmoterminal/pull/2327) ([#2326](https://github.com/receptron/mulmoterminal/issues/2326)) — Accounting's entry moves onto the Collections screen.
- [#2331](https://github.com/receptron/mulmoterminal/pull/2331) — the grid-ordering button opens a menu of Auto / Manual / Priority with the current one
  checked, instead of cycling on each click.
- [#2338](https://github.com/receptron/mulmoterminal/pull/2338) — closing a worktree cell from the roster's ⋮ or the keyboard asks keep / remove, as the
  cell's own close does (the cell is enlarged first so the dialog is on screen); the roster's drag
  tip goes through i18n.
- [#2344](https://github.com/receptron/mulmoterminal/pull/2344) ([#2340](https://github.com/receptron/mulmoterminal/issues/2340)) — distinct glyphs where one shape meant two things: cell close
  (`power_settings_new`) against a pane's hide (`right_panel_close`), the sound toggle
  (`volume_up` / `volume_off` / `volume_mute`) against notifications, and manual order (`reorder`).
- [#2346](https://github.com/receptron/mulmoterminal/pull/2346) — cell chrome that fits each zoomed layout: the roster hides the enlarged cell's left /
  right arrows, a filmstrip thumbnail shows only its directory and close for every cell type, and the
  roster / strip toggle hides while another screen is open.
- [#2348](https://github.com/receptron/mulmoterminal/pull/2348) ([#2341](https://github.com/receptron/mulmoterminal/issues/2341)) — Rooms, Blueprints and Worklog sit behind one toolbar menu, each with an
  icon, a name and one line; Pull requests stays its own button.
- [#2350](https://github.com/receptron/mulmoterminal/pull/2350) ([#2349](https://github.com/receptron/mulmoterminal/issues/2349)) — *Insert a file path* moves into the path menu and out of the default
  header buttons (it stays a valid `pickFile` button); a failed file drop points at whichever picker
  the terminal actually has.
- [#2354](https://github.com/receptron/mulmoterminal/pull/2354) ([#2353](https://github.com/receptron/mulmoterminal/issues/2353)) — the cell header's **+** is removed; the toolbar's **+**, the path menu's
  *New terminal here* and `terminal-new-here` remain.
- [#2359](https://github.com/receptron/mulmoterminal/pull/2359) ([#2335](https://github.com/receptron/mulmoterminal/issues/2335)) — a `mark-unread` keymap action: the roster ⋮'s mark unread / read from
  the keyboard, on the enlarged cell or the one holding the cursor.
- [#2362](https://github.com/receptron/mulmoterminal/pull/2362) ([#2361](https://github.com/receptron/mulmoterminal/issues/2361)) — GitHub destinations use GitHub's own Octicons (path data copied from
  `@primer/octicons`, MIT), and a configured button's `icon` can name one as `github:<name>`.
- [#2370](https://github.com/receptron/mulmoterminal/pull/2370) ([#2364](https://github.com/receptron/mulmoterminal/issues/2364)) — the path menu is on every cell (Run command and launcher cells too, a
  Run command without *Insert a file path*), and the row-1 Files button is removed.
- [#2371](https://github.com/receptron/mulmoterminal/pull/2371) ([#2366](https://github.com/receptron/mulmoterminal/issues/2366)) — header buttons can be grouped into a folder (`items`, one level): one
  icon opening a menu of its buttons; a folder's `when` gates the whole folder, ids stay unique.
- [#2377](https://github.com/receptron/mulmoterminal/pull/2377) ([#2374](https://github.com/receptron/mulmoterminal/issues/2374)) — the path menu leads with *Insert a file path*, its file items follow the
  UI language, and its repository section is headed GitHub or GitLab (GitLab's own pages under
  `/-/`, including `gitlabHosts`); the toolbar's Pull requests shows GitHub's mark.
- [#2378](https://github.com/receptron/mulmoterminal/pull/2378) ([#2375](https://github.com/receptron/mulmoterminal/issues/2375)) — in manual order a roster row is dragged by its header; the separate
  drag handle is gone, and the ordering menu's Manual line says so.
- [#2382](https://github.com/receptron/mulmoterminal/pull/2382) ([#2381](https://github.com/receptron/mulmoterminal/issues/2381)) — the five pane buttons become two menus: **History** (prompts you sent,
  conversation, activity timeline — moved from row 2) and **Tools** (tools used, canvas,
  collections). On a tile the panes are listed disabled with "enlarge to open".
- [#2383](https://github.com/receptron/mulmoterminal/pull/2383) ([#2368](https://github.com/receptron/mulmoterminal/issues/2368)) — the grid's `toggle-files` path, left with no emitter by #2370, is removed.
- [#2387](https://github.com/receptron/mulmoterminal/pull/2387) ([#2386](https://github.com/receptron/mulmoterminal/issues/2386)) — the Tools menu ends with **Restart the agent**, pickable from a tile too.
- [#2389](https://github.com/receptron/mulmoterminal/pull/2389) ([#2388](https://github.com/receptron/mulmoterminal/issues/2388)) — expand / restore sits beside close at the header's end.
- [#2393](https://github.com/receptron/mulmoterminal/pull/2393) ([#2391](https://github.com/receptron/mulmoterminal/issues/2391)) — a filmstrip thumbnail carries the roster row's ⋮ (mark unread / read,
  move left / right, set aside, close).

### Blueprints

- [#2302](https://github.com/receptron/mulmoterminal/pull/2302) — the first document pack: a `docs` base (a folder of documents, no git needed) and a
  `style` usecase that measures model texts with chaff and writes the house style twice, as
  `chaff.yaml` for the machine and `STYLE.md` for the writer.
- [#2304](https://github.com/receptron/mulmoterminal/pull/2304) — `write`: writes a requested document to the house style, part by part.
- [#2306](https://github.com/receptron/mulmoterminal/pull/2306) — `polish`: brings existing documents up to the house style without changing what they say.
- [#2309](https://github.com/receptron/mulmoterminal/pull/2309) — `review`: a contract's or policy's contradictions, broken references and vague points,
  with quoted findings and, if asked, a proposed revision in a separate file.
- [#2312](https://github.com/receptron/mulmoterminal/pull/2312) — `ask`: answers questions from the documents with quoted references, and says when the
  documents do not say.
- [#2328](https://github.com/receptron/mulmoterminal/pull/2328) — `verify`: an itinerary's or estimate's weekdays, order, overlaps and totals checked by
  machine; the AI only turns prose into a table, and every value must be in its quotation.
- [#2355](https://github.com/receptron/mulmoterminal/pull/2355) — examples for the document blueprints, with sample documents placed in the folder.
- [#2357](https://github.com/receptron/mulmoterminal/pull/2357) — a finished build shows its report in the run view.
- [#2385](https://github.com/receptron/mulmoterminal/pull/2385) — the run view lists the files changed since the build started, each opening in the Files
  view, plus a button for the folder.
- [#2332](https://github.com/receptron/mulmoterminal/pull/2332) — `review` drafts reports to chaff for the structure results it overturns; nothing is sent.
- [#2339](https://github.com/receptron/mulmoterminal/pull/2339) — `polish` and `write` can set a chaff finding aside with a reason; what chaff misread becomes
  a draft report.
- [#2307](https://github.com/receptron/mulmoterminal/pull/2307), [#2322](https://github.com/receptron/mulmoterminal/pull/2322), [#2334](https://github.com/receptron/mulmoterminal/pull/2334), [#2369](https://github.com/receptron/mulmoterminal/pull/2369) — the document packs move to chaffjs 0.7, 0.8, 0.9 and 0.10.
- [#2376](https://github.com/receptron/mulmoterminal/pull/2376) ([#2373](https://github.com/receptron/mulmoterminal/issues/2373)) — refusals reach the screen in the person's language (five locales),
  falling back to the English `error` for a reason the page does not know.
- [#2380](https://github.com/receptron/mulmoterminal/pull/2380) — the executor's own step notes (another build in the folder, an untrusted folder, answers
  not written, a session that ended early) are shown in the person's language.
- [#2400](https://github.com/receptron/mulmoterminal/pull/2400) — an example can start in a new folder the form suggests (beside a recent build or the
  server's working folder, where it will be trusted): only the last level is created, and a missing
  parent or a folder another start just made is refused in the person's language.
- [#2397](https://github.com/receptron/mulmoterminal/pull/2397) — the Marketplace's refusals and failures reach the screen in the person's language;
  a refresh after install / uninstall no longer clears them.
- [#2363](https://github.com/receptron/mulmoterminal/pull/2363) — builds that share a folder each keep their own answers, and two never run there at once.
- [#2314](https://github.com/receptron/mulmoterminal/pull/2314) — a folder inside a git worktree is trusted through its main repository, as Claude Code does.

### CLI

- [#2398](https://github.com/receptron/mulmoterminal/pull/2398) ([#2352](https://github.com/receptron/mulmoterminal/issues/2352)) — a Claude Code too old for `--permission-mode auto` no
  longer exits with an argument error: before a new claude cell starts, the server reads the modes
  that binary accepts and the cell says it is too old, with the modes it does take and how to update.
- [#2365](https://github.com/receptron/mulmoterminal/pull/2365) ([#2351](https://github.com/receptron/mulmoterminal/issues/2351)) — on Node older than 22.12, `npx mulmoterminal` stops before spawning
  anything, with a banner and the upgrade steps, instead of a server that died on
  `--env-file-if-exists`.

### Dependencies

- [#2320](https://github.com/receptron/mulmoterminal/pull/2320) — `@mulmoclaude/core` 5.7.1, `@mulmoclaude/collection-plugin` 5.5.0, `@mulmoclaude/form-plugin`
  2.1.0, `@modelcontextprotocol/sdk` 1.30.1, `dompurify` 3.4.16.
- [#2345](https://github.com/receptron/mulmoterminal/pull/2345) — `gui-chat-protocol` 2.2.0.

### Tests

- [#2390](https://github.com/receptron/mulmoterminal/pull/2390) ([#2372](https://github.com/receptron/mulmoterminal/issues/2372)) — the Windows picker-encoding spec pays PowerShell's cold start
  in `beforeAll`, so its first case no longer times out on unrelated PRs.

## mulmoterminal@6.5.0 — 2026-09-27

> **Setup guide:** [6.5.0 — Blueprints (experimental), and marking a session unread](https://receptron.github.io/mulmoterminal/guide/en/v6.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.5.0.html))

### Blueprints (experimental)

- **[#2246](https://github.com/receptron/mulmoterminal/issues/2246), [#2288](https://github.com/receptron/mulmoterminal/issues/2288)** ([#2297](https://github.com/receptron/mulmoterminal/pull/2297)) — a **blueprint pack** (a base × a usecase) interviews
  you, writes the answers up as a specification, and then runs the implementation step by step in
  Claude Code sessions. Each step has a machine check before the next one starts; the run stops only
  for what a person must decide (approving the specification, billing, publishing, deletion,
  credentials). A **Blueprints** toolbar button opens a full-screen view: the build list, the
  new-build form (the interview), one build's live view, and a pack **Marketplace**. It was built on
  `experiment/blueprint`, each part through its own reviewed PR, and lands on `main` in [#2297](https://github.com/receptron/mulmoterminal/pull/2297):
  - [#2248](https://github.com/receptron/mulmoterminal/pull/2248) — the pack format: manifests, the interview (questions asked only when unanswered and
    applicable), plan composition (a base's steps with a usecase's steps inserted) and the step
    state machine, as pure functions in `common/blueprint/`.
  - [#2247](https://github.com/receptron/mulmoterminal/pull/2247) — the Firebase base pack, the `internal` (in-house business app) usecase, and the
    executor that runs each step in a Claude Code session and decides completion by its check
    (`server/blueprint/`, `/api/blueprints/*`).
  - [#2254](https://github.com/receptron/mulmoterminal/pull/2254) — the full-screen view (`/blueprints`, `/blueprints/:run`): start a build, follow it,
    and approve / reject / answer / retry where it stops. Steps still run as grid terminals.
  - [#2256](https://github.com/receptron/mulmoterminal/pull/2256) — the Marketplace: install packs from a registry JSON (git repository, branch or tag,
    directory); registries live in `~/.mulmoterminal/blueprints/registries.json`.
  - [#2271](https://github.com/receptron/mulmoterminal/pull/2271), [#2272](https://github.com/receptron/mulmoterminal/pull/2272) — the Firebase pack verified against real Firebase and real Claude
    sessions through the dev deploy. Fixes found on the way: JDK 21 is required by current
    firebase-tools (the manifest said 11; `checks/java21.sh` finds a JDK 21+ without changing your
    default `java`), the signed-in account must match the project, and more.
  - [#2273](https://github.com/receptron/mulmoterminal/pull/2273) — the `local` base (Express + SQLite via `node:sqlite` + Vue: no cloud account, no
    billing), the `product` ("build anything") usecase, and example presets.
  - [#2274](https://github.com/receptron/mulmoterminal/pull/2274) — refine the specification by conversation beside the rendered spec, and see what the
    step's agent is doing and for how long.
  - [#2277](https://github.com/receptron/mulmoterminal/pull/2277) — `product` also composes on Firebase (feature and acceptance steps checked by the
    emulator tests); more presets (mini SNS, household budget, team taskboard, quote builder, ringi);
    a step's terminal is closed before the next step starts, so a retry never shares its folder with
    a predecessor's leftover background work (seen in a real run).
  - [#2285](https://github.com/receptron/mulmoterminal/pull/2285) — a Firebase deploy counts as done only when a person could use it (Hosting's
    `init.json` instead of a `.env`, Google sign-in enabled, the page rendered in headless Chrome);
    beginner guides; **one executor per machine** — a second MulmoTerminal shows the builds but
    refuses changes.
  - [#2291](https://github.com/receptron/mulmoterminal/pull/2291), [#2292](https://github.com/receptron/mulmoterminal/pull/2292) — the `repo` base and `refactor` usecase tidy an **existing** TS/JS
    repository through PRs and merges, using the `refactor-safely` / `decompose-function` method,
    with a Codex cross-review in each round when `codex` is installed.
  - [#2293](https://github.com/receptron/mulmoterminal/pull/2293) — the CI check recognises `yarn run <gate>` and `npm test`.
  - [#2294](https://github.com/receptron/mulmoterminal/pull/2294) — the folder-trust check and the specs hold on Windows (`path.resolve` on both sides).
  - [#2295](https://github.com/receptron/mulmoterminal/pull/2295) — the built-in packs are shipped in the npm package (`blueprints/` in `files`,
    pinned by a spec); before this an npm install had an empty picker.
  - [#2296](https://github.com/receptron/mulmoterminal/pull/2296) — `main` merged into the branch before landing (one hand-resolved import clash).
  - [#2298](https://github.com/receptron/mulmoterminal/pull/2298) — the untrusted-directory route spec holds where `tmpdir()` is `/tmp`.

  Blueprints is **experimental**: the packs and their questions are in Japanese for now, a build
  needs a folder Claude Code already trusts, and every step is its own Claude session.
  Guide: [Blueprints](https://receptron.github.io/mulmoterminal/guide/en/blueprints.html).

### Mark a session unread from the cockpit roster

- **[#2299](https://github.com/receptron/mulmoterminal/issues/2299)** ([#2300](https://github.com/receptron/mulmoterminal/pull/2300)) — every roster row has a ⋮ action menu, in any sort order, and a
  right-click on the row opens it at the pointer. **Mark unread** restores the green *done* colour on
  an idle row (a new `attention` socket frame, applied as waiting under its own `MarkedUnread`
  event, so no attention sound plays); **Mark read** clears a waiting row. The item is offered only
  while the cell's socket is open. **Set aside** and **Close** sit at the bottom, away from Mark
  unread; Close takes the `terminal-close` path (ends the session, keeps any worktree). Move up /
  down remain in manual sort. Menu words are translated in all five locales.

### Documentation

- [#2289](https://github.com/receptron/mulmoterminal/pull/2289) — the shared-apps guide walks one app through end to end (taking attendance) and says
  where a shared app meets a MulmoClaude collection, with a link to the public collections registry.
- [#2290](https://github.com/receptron/mulmoterminal/pull/2290) — a Japanese version of the shared-apps guide, the one guide page that had none.

## mulmoterminal@6.4.0 — 2026-09-26

> **Setup guide:** [6.4.0 — a command palette, two-key shortcuts, and a preview in your theme](https://receptron.github.io/mulmoterminal/guide/en/v6.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.4.0.html))

### Command palette

- **[#2266](https://github.com/receptron/mulmoterminal/issues/2266)** ([#2286](https://github.com/receptron/mulmoterminal/pull/2286))
  — a **Commands** toolbar button, and a new `command-palette` keymap action with **no default
  binding** (the no-default-keys policy stands; the docs suggest `"Cmd+Shift+p"`). The palette lists
  every grid action except `copy` / `paste`, with a one-line description (all five locales) and the
  user's binding, matched by name or id with the file finder's matcher. An action the view cannot
  run is greyed out with the reason. While the grid is not in front (another view, Settings, the
  launch panel), every row is disabled and a pick is refused — the same condition that makes the
  grid leave a key alone (found in cross review: a pick used to act on the hidden grid). The grid's
  key handling moved into `useGridKeys` along the way, with the yield checks in the same order.

### Two-key keymap sequences

- **[#2265](https://github.com/receptron/mulmoterminal/issues/2265)** ([#2283](https://github.com/receptron/mulmoterminal/pull/2283), [#2287](https://github.com/receptron/mulmoterminal/pull/2287))
  — a binding can be two keys separated by a space (`"files-find": "Cmd+k p"`). The first key waits
  up to three seconds with a hint listing what can follow; a bare `Esc` always cancels, as does any
  key not listed; a lone modifier keeps the wait. `copy`, `paste` and `send` stay single-key. The
  startup check warns when a sequence's first key is also bound on its own (naming every such
  binding), when two actions claim one sequence, and about a bare `Escape` as a second key. A key
  containing whitespace — which used to be accepted as one keystroke that never fired — is now a
  startup error. #2287 gives the hint the app's sans-serif font; it rendered in serif.

### The Markdown preview follows the app's theme

- **[#2263](https://github.com/receptron/mulmoterminal/issues/2263)** ([#2284](https://github.com/receptron/mulmoterminal/pull/2284))
  — the pane passes the painted theme's colours (built-in or custom) on the embed URL and the server
  writes them into the document's own style, so a dark app theme no longer shows a white preview on
  a light OS. Only hex colours pass; any other value drops the whole theme. The plain new-tab
  document keeps following the system theme.

## mulmoterminal@6.3.0 — 2026-09-26

> **Setup guide:** [6.3.0 — the Markdown preview shows what you wrote](https://receptron.github.io/mulmoterminal/guide/en/v6.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.3.0.html))

### The Markdown preview

- **[#2261](https://github.com/receptron/mulmoterminal/issues/2261)** ([#2278](https://github.com/receptron/mulmoterminal/pull/2278))
  — relative images 404'd, because the preview document is served from `/api/files/browse/md` and
  the browser resolved `src` under `/api/files/browse/`. The server now rewrites a relative image
  `src` to `/api/files/raw?cwd=<base>&path=<resolved>`, resolved against the document's own
  directory (measured from the requested path, not the real path, since that is where the browser
  resolves it). Schemes, root- and protocol-relative paths, `#` / `?` references, malformed
  escapes, and paths that climb above the base are left as written. The raw route's
  `authorizedServingBase` is unchanged, so an image resolves only under the workspace or a live
  session's directory.
- **[#2264](https://github.com/receptron/mulmoterminal/issues/2264)** ([#2280](https://github.com/receptron/mulmoterminal/pull/2280))
  — a leading YAML front matter block rendered as a rule and a heading made of its keys. The
  preview now renders `splitFrontmatter(text).body` from `@mulmoclaude/markdown-utils`, the parser
  MulmoClaude and the Canvas markdown plugin use, so a block is dropped only when it parses as
  YAML, and a document that opens with a `---` rule keeps it. `@mulmoclaude/markdown-utils` becomes
  a direct dependency (already installed through the markdown plugin). The wiki keeps its own rule.
- **[#2259](https://github.com/receptron/mulmoterminal/issues/2259)** ([#2279](https://github.com/receptron/mulmoterminal/pull/2279))
  — an external link loaded inside the preview iframe (`sandbox="allow-scripts"`, no
  `allow-popups`), where most sites show "refused to connect". The preview's nonce'd reporter now
  catches a click on a link whose attribute is `http(s)://…` and posts `navigate`; the pane
  re-validates it as http/https and opens it with `noopener,noreferrer`. Measured in Chrome with
  the popup blocker on: the click's activation reaches the parent, so the sandbox is not loosened.
  `target="_blank"` was deliberately not added to the plain document (the new tab a clicked `.md`
  opens): under CSP `sandbox` it opens nothing. Relative links and anchors are unchanged.
- **[#2262](https://github.com/receptron/mulmoterminal/issues/2262)** ([#2282](https://github.com/receptron/mulmoterminal/pull/2282))
  — Preview showed the file on disk, not unsaved edits. Switching to Preview now saves first and
  switches only if the save landed; a 409 keeps the editor with the conflict banner, an error keeps
  it with the message, and the button is disabled while a save is in flight. Found in review and
  fixed for Save / ⌘S too: a save whose write came back after another file had been opened applied
  its version, conflict or error to that file. `save()` now drops an outcome whose read generation
  has moved on.

### Files pane

- **[#2260](https://github.com/receptron/mulmoterminal/issues/2260)** ([#2276](https://github.com/receptron/mulmoterminal/pull/2276))
  — clicking a terminal path outside the cell's directory returned `path escapes the project root`,
  because the link sent the cell's cwd as the base. A path outside the cwd (absolute, `~`, or a
  `..` climb) is now sent as its parent directory plus its name, and the server's `resolveBase`
  expands a leading `~`. A `~/…` path is no longer claimed by the pane beside the cell (the browser
  cannot tell whether it is inside), so it opens in a tab even when it is inside the cell.
- **[#2258](https://github.com/receptron/mulmoterminal/issues/2258)** ([#2275](https://github.com/receptron/mulmoterminal/pull/2275))
  — undo right after opening a file undid the load: the editor emptied (or went back to the
  previous file), was marked dirty, and the pane saved it on the way out. Loading a file now
  replaces the whole `EditorState`, so the load is not in the undo history and never reaches the
  change listener.

### Dependencies

- ([#2281](https://github.com/receptron/mulmoterminal/pull/2281)) — `resolutions` pin
  `@xmldom/xmldom` to `^0.9.12` and `lodash-es` to `^4.18.1`, clearing `yarn audit` advisories that
  their parents (`speech-rule-engine`, `chevrotain` via mermaid) pin to vulnerable exact versions.
  This affects the repository's own lockfile only.

## mulmoterminal@6.2.0 — 2026-09-25

> **Setup guide:** [6.2.0 — Codex cells say when they are waiting for your approval](https://receptron.github.io/mulmoterminal/guide/en/v6.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.2.0.html))

### Codex approval prompts read as "Needs input"

- **[#2245](https://github.com/receptron/mulmoterminal/issues/2245)** ([#2250](https://github.com/receptron/mulmoterminal/pull/2250))
  — a Codex cell stayed on "working" for as long as Codex sat on its own approval prompt, because
  its status came from the rollout, which records nothing while the prompt is up. Codex 0.156 has
  hooks, and its `PermissionRequest` fires only when the prompt is shown (measured: never on a tool
  call that needed no approval). MulmoTerminal now registers that one hook with `-c` and translates
  it into Claude's `Notification`. The cell reads "Needs input", beeps when unwatched, and sends the
  Waiting-for-you push.
  - Codex asks the user to trust a hook once, and again whenever its content changes. The command
    is therefore a constant that reads the port and session from `MULMOTERMINAL_PORT` /
    `MULMOTERMINAL_SESSION_ID`, so one answer covers every later cell. Declining leaves the cell
    as it was in 6.1.0: the rollout remains the source for turn start and end, and a denied approval
    ends the turn there with `turn_aborted`.
  - Not registered for a spawn that types a seed prompt (collection actions, background chats),
    where the one-time trust dialog would take the prompt, nor on Windows.
  - The hook discards its stdout (Codex reads it as a decision) and ends with `|| true`, so a
    stopped server never reads as a refusal.

### Agent hooks no longer go through an inherited proxy

- **[#2253](https://github.com/receptron/mulmoterminal/issues/2253)** ([#2255](https://github.com/receptron/mulmoterminal/pull/2255))
  — curl sends even a `localhost` / `127.0.0.1` URL to an `http_proxy` or `ALL_PROXY` it
  inherits, and those variables reach every agent pane. The Claude hook, the rate-limit status
  line, Copilot's bash hook and the eight `curl` lines in the bundled skills now pass
  `--noproxy <host>`, like the Codex hook. With a proxy set, a Claude cell's status updates again,
  and prompts and tool input no longer reach the proxy. One spec runs every such command through
  `/bin/sh` under a proxy, and fails on any loopback `curl` in a bundled skill that lacks the flag.
  Copilot's PowerShell variant is unchanged (`-NoProxy` is PowerShell 7 only).

### Docs

- **[#2252](https://github.com/receptron/mulmoterminal/pull/2252)** — the FAQ's questions (English
  and Japanese) are published as `FAQPage` structured data, built from the page's own headings in
  Liquid rather than copied by hand.

## mulmoterminal@6.1.0 — 2026-09-25

> **Setup guide:** [6.1.0 — A picture behind a project's terminals](https://receptron.github.io/mulmoterminal/guide/en/v6.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.1.0.html))

### A background image per directory

- **[#2244](https://github.com/receptron/mulmoterminal/pull/2244)** — `.mulmoterminal.json` gains
  `backgroundImage`: a picture shown faintly behind that directory's terminals, Eterm style, at the
  opacity the user chooses (`{ "image", "opacity", "fit" }`, or a bare string for 15% and `cover`).
  - Drawn over the terminal body with a blend that follows the theme (`screen` on dark, `multiply`
    on light), so the text stays readable; xterm's canvas stays opaque.
  - The image follows `icon`'s rules — a file confined to the directory, served by the new
    `GET /api/dir-background` with the same headers as `/api/dir-icon`, or an http(s) / `data:image`
    URL — and is drawn as an `<img>`, so nothing from the config is spliced into CSS.
  - An unusable value drops the whole key, which the settings preview reports as ignored; a valid
    one gets a "Background image" row. Worktrees inherit it as written.

## mulmoterminal@6.0.0 — 2026-09-24

> **Setup guide:** [6.0.0 — Choose the agent and account an issue starts in](https://receptron.github.io/mulmoterminal/guide/en/v6.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v6.0.0.html))

### Choose the agent and account an issue's work starts in

- **[#2226](https://github.com/receptron/mulmoterminal/issues/2226)** ([#2242](https://github.com/receptron/mulmoterminal/pull/2242))
  — the PRs & Issues view gets a **Start issues in** row. It picks the agent an issue row's start
  button opens, and for Claude Code or Codex with `accounts` configured, the account. It follows
  `defaultAgent` until picked and is remembered per browser, in keys separate from the chat
  launcher's. A resumed session keeps its own agent and account; the phone path stays on the default
  login.
  - `POST /api/issues/start` takes `account`. An id that is not one of that agent's configured
    accounts is a **400**, not a silent fall back to the default login. The new session is bound
    to the account before it spawns.
  - While a non-Claude agent is picked, a standing warning says the issue text runs at once, and for
    every agent but Codex under its own tool auto-approval. The table behind it is kept in step with
    each agent's spawn flags by hand.
  - An agent this machine cannot start is listed but disabled. A remembered pick that became
    unavailable shows the #2230 notice with its install link, and the start is refused before any
    request is made.

### Docs

- **[#2241](https://github.com/receptron/mulmoterminal/pull/2241)** — screenshots for the 5.8.0
  setup guide and the accounts guide.

## mulmoterminal@5.8.0 — 2026-09-24

> **Setup guide:** [5.8.0 — A second subscription per cell (beta), and agents you cannot start say so](https://receptron.github.io/mulmoterminal/guide/en/v5.8.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.8.0.html))

### A cell per subscription — `accounts` (beta)

- **[#2215](https://github.com/receptron/mulmoterminal/issues/2215)** — someone with more than one
  Claude Code or Codex subscription can now run some cells on each. An **account** names a second
  config directory (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`). A user with no `accounts` sees no change: a
  cell on the default login gets no variable added, because Claude Code keys its login on the
  variable being set at all. **Beta**: covered by specs and isolated-server runs, not yet by a day
  of real use.
  - **Server core** ([#2232](https://github.com/receptron/mulmoterminal/pull/2232)) — the `accounts`
    config key (`{ id, label, agent, home }`, up to 8), a session bound to its account once and for
    good (`~/.mulmoterminal/account-sessions.jsonl`), the spawn env passed through tmux, and every
    reader (resume, cost, titles, history, session lists) following the session's home.
  - **UI** ([#2235](https://github.com/receptron/mulmoterminal/pull/2235)) — an **ACCOUNT** select in
    the launch form and the launch panel, the account named on the cell's header, account names on
    resumable sessions, and a read-only list in Settings → Models and backends.
  - **GUI tools and bundled skills** ([#2236](https://github.com/receptron/mulmoterminal/pull/2236))
    — a project cell on an account is handed the directory's tool groups as a generated
    `--mcp-config` under the same ids, and the `mulmoterminal-*` skills are installed into every
    account's home.
  - **Usage** ([#2238](https://github.com/receptron/mulmoterminal/pull/2238)) — each account's
    5h / 7d windows in the toolbar, named. A Claude account is probed under its own login, a Codex
    account read from its own rollouts. Meters and caches are keyed by the login (`<agent>:<home>`),
    and a probe reports with a key minted for it, so a reading always lands on the login it
    measured. A Claude account that cannot be measured yet shows `<label> n/a` with the reason.
    With no accounts, `/api/rate-limits` and the toolbar are unchanged.
  - **Guide** ([#2240](https://github.com/receptron/mulmoterminal/pull/2240)) — a step-by-step
    page, *Several subscriptions side by side (beta)*, in English and Japanese.

### `CLAUDE_CONFIG_DIR` and `CODEX_HOME` are followed everywhere

- **[#2222](https://github.com/receptron/mulmoterminal/issues/2222)** ([#2223](https://github.com/receptron/mulmoterminal/pull/2223)) —
  every agent's config home now resolves through one table (`server/agents/agent-homes.ts`), so a
  new agent without a row is a type error. No behaviour change on its own.
- **[#2224](https://github.com/receptron/mulmoterminal/issues/2224)** ([#2225](https://github.com/receptron/mulmoterminal/pull/2225)) —
  with `CLAUDE_CONFIG_DIR` set, the session list, resume, prompt history and bundled skills looked
  in `~/.claude` and came back empty; with `CODEX_HOME` set, the Codex usage gauge was empty. Both
  now read where the agent writes. Bundled skills go into the relocated home as well as
  `~/.claude/skills`.

### An agent this machine cannot start is dimmed, with its install guide

- **[#2229](https://github.com/receptron/mulmoterminal/issues/2229)** ([#2237](https://github.com/receptron/mulmoterminal/pull/2237)) —
  `GET /api/agents/availability` reports which hosted agents can start, using the same check the
  spawn preflight makes (`<AGENT>_BIN` overrides included). It is checked once at server start.
- **[#2230](https://github.com/receptron/mulmoterminal/issues/2230)** ([#2239](https://github.com/receptron/mulmoterminal/pull/2239)) —
  an unavailable agent is dimmed in the new-cell Agent Picker. Picking it explains why and links the
  maker's install guide, from one table (`bin/agent-install-guides.json`) that the CLI's
  missing-agent message also reads. Every path that would start it goes through one guard.

### Issue work

- **[#2227](https://github.com/receptron/mulmoterminal/issues/2227)** ([#2231](https://github.com/receptron/mulmoterminal/pull/2231)) —
  starting an issue whose worktree already held a session resumed it as Claude whatever it was, so a
  Codex conversation could be replaced by a new Claude session. The reply now carries the agent, and
  the cell opens as it.
- **[#2228](https://github.com/receptron/mulmoterminal/issues/2228)** ([#2234](https://github.com/receptron/mulmoterminal/pull/2234)) —
  `POST /api/issues/start` and the phone's `startIssueWork` accept an optional `agent`, and each
  hosted agent is started as a project cell with its own tools. No UI sends one yet; absent means
  `claude`, so behaviour is unchanged.

## mulmoterminal@5.7.0 — 2026-09-24

> **Setup guide:** [5.7.0 — A way back from history view, and phone rows that say what they are](https://receptron.github.io/mulmoterminal/guide/en/v5.7.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.7.0.html))

### A cell in tmux copy-mode says so, and offers a way back

- **[#2207](https://github.com/receptron/mulmoterminal/issues/2207)** ([#2220](https://github.com/receptron/mulmoterminal/pull/2220)) —
  scrolling a shell or Codex cell back with the wheel, or dragging in it, puts the pane in tmux
  copy-mode. From then on every key goes to tmux: under `mode-keys vi` hjkl move a cursor, other
  letters vanish, and nothing on screen said why.

  The cell now shows a **"Viewing history"** banner under its header with a **Back to input**
  button (`q` still works). Leaving runs tmux's own `cancel`, so nothing reaches the program, and it
  finishes before the next key is written — keys typed right after the button are not eaten.

  Detection follows input rather than polling: after a keystroke the server asks tmux about that
  one pane, and tells the browser only when the answer changes, so idle sessions cost nothing.
  Copy-mode entered from outside the app (a separate `tmux attach`) is noticed on the next input
  to that pane. Two new WebSocket frames carry it: `paneMode` (server to browser) and
  `exitCopyMode` (browser to server).

### Phone terminal list: no bare UUID when the host can name the row

- **[#2210](https://github.com/receptron/mulmoterminal/issues/2210)** ([#2221](https://github.com/receptron/mulmoterminal/pull/2221)) —
  a running session with no note, no AI title and no recorded title was listed on the phone by its
  UUID. The host now names it from the conversation on disk — the transcript's title, the agent's
  own title, the latest prompt, the first message — then by `<project> · <agent>`, and uses the id
  only when nothing is known. A `/clear`ed session reads nothing from the conversation it ended,
  and which sessions are listed does not change.

  Each row also carries the latest prompt as a new optional `prompt` field. The phone shows it once
  mulmoserver renders it ([mulmoserver#287](https://github.com/receptron/mulmoserver/issues/287),
  which also covers showing the directory by project name).

### Documentation

- **[#2218](https://github.com/receptron/mulmoterminal/pull/2218)** — `docs/file-surfaces.md`
  records why the right pane, the full-screen `/files` view, the document watcher and
  `presentDocument` may each reach a different set of files: the reach is set by who chose the
  path. It is also why a mermaid fence renders in the right pane and as code at `/files`.

### Internals

- **[#2217](https://github.com/receptron/mulmoterminal/pull/2217)** — lockfile refresh.

## mulmoterminal@5.6.0 — 2026-09-23

> **Setup guide:** [5.6.0 — A refused deletion stops reading as a failed push](https://receptron.github.io/mulmoterminal/guide/en/v5.6.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.6.0.html))

### A deletion Google refuses no longer hides the push that worked

- **[mulmoclaude#3272](https://github.com/receptron/mulmoclaude/issues/3272)** — with
  `propagateDeletes` on, a deletion Google declines (an event with attendees) used to be reported
  in the same list as a record that could not be pushed. One refusal took the whole message with
  it: a push that created ten events and had one deletion declined said only "Push failed", and
  the ten were never mentioned.

  Core now reports a refused deletion as its own thing, and this host carries it on the wire beside
  the rest rather than folded into `skipped`. The message names both halves — what the push did,
  and which deletions were left standing and why.

  This was the last of the three problems 5.5.0 shipped with. The other two turned out differently:
  the wording of an applied deletion was fixed upstream in time for 5.5.0, and the claim that an
  unattended delete leaves no record was **mine, and wrong** — every deleted event is logged, one
  line each. That correction went out with 5.5.0's own pages.

### Internals

- `@mulmoclaude/core` 5.5.0, `collection-plugin` 5.3.0, `markdown-plugin` 5.1.0 and
  `shapescript-plugin` 7.1.0. The core and plugin moves are what deliver the fix above; the other
  two are their own upstream fixes.

## mulmoterminal@5.5.0 — 2026-09-23

> **Setup guide:** [5.5.0 — A way out of a language you cannot read, and a push that says what it deleted](https://receptron.github.io/mulmoterminal/guide/en/v5.5.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.5.0.html))

### The MulmoClaude packages move to the core 5 line

- **[#2208](https://github.com/receptron/mulmoterminal/issues/2208)** — `@mulmoclaude/core` and
  the eight bundled plugins go up together, because each plugin major raises its peer to core 5
  and the set resolves only as a whole.

  What this changes for a user is the calendar push. A collection can now opt in with
  `propagateDeletes`, and when it does, deleting a record deletes the Google event — for every
  attendee, not just for you. The push response says how many went, the way MulmoClaude's
  already did; before this the count was computed upstream and dropped on the way out, so the
  two hosts answered the same collection differently. The toast names that count too, and
  reports local deletions that did NOT carry as their own, smaller number.

  Two things to know before you turn it on, both upstream and neither fixable here.

  A deletion Google declines — an event with attendees — is reported in the same list as a record
  that could not be pushed, so the toast reads as a failed push and hides the creates that did
  land.

  And if you also set `autoPush`, the scheduled sync deletes with a thinner record than the button
  does. Every deleted event is logged either way, one line each, carrying the event id. What the
  unattended run does not get is a summary: the engine's own report carries neither delete count,
  and the per-event lines do not say which collection they came from. So an unattended deletion is
  traceable, but you read it event by event rather than as a total.

### A way back from a language you cannot read

- **[#2204](https://github.com/receptron/mulmoterminal/issues/2204)** — 5.4.0 put the interface in
  five languages and left no exit from four of them. Picking one you cannot read is easy — the
  entry above yours in a list, a phone you share — and everything that leads back to the picker
  was written in the language you just left: the Settings sidebar row, the picker's own label, and
  the `auto` option. The picker's own entries were fine, because they are endonyms and a speaker
  scans for what they call their own language; you just could not get to them.

  Each of those now carries its English beside it — `언어 (Language)`, `한국어 (Korean)` — and the
  sidebar row is the one that matters, because it has to be found among two dozen entries before
  the endonyms can help. English is not there as a language everyone reads: it is the one string
  this screen can spell the same way whatever is selected, so it can be recognised rather than
  read. Nothing is doubled on an English screen, and **no other Settings row carries English** —
  an exit that looks like every other row is not an exit.

### Internals

- **[#2211](https://github.com/receptron/mulmoterminal/pull/2211)** — a routine dependency refresh
  (codemirror state, genai, marked, material-symbols, tsx, typescript-eslint), all patch or minor.
  No behaviour change; it is here so the lockfile churn in this tag has a stated reason.

## mulmoterminal@5.4.0 — 2026-09-20

> **Setup guide:** [5.4.0 — The interface speaks your language, and a long-running server tidies up after itself](https://receptron.github.io/mulmoterminal/guide/en/v5.4.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.4.0.html))

### The interface speaks Chinese and Korean

- **[#2180](https://github.com/receptron/mulmoterminal/pull/2180)** — the UI adds **简体中文**
  (`zh-CN`), **繁體中文** (`zh-TW`) and **한국어** (`ko`), and the README ships in those scripts
  too. What is translated is the scope i18n already covers — the Settings modal — and the app
  goes on saying so rather than implying the whole app moved.

  `auto` stopped being a list of tags this repo maintains. It asks **CLDR** what the browser's
  language resolves to, which is why `zh-HK` lands on Traditional and `zh-yue` does as well: the
  canonical form of that extlang replaces its prefix, and CLDR expands it under Traditional Hong
  Kong. Settings also separates what the browser **asked for** from what it **resolved to**, so
  the line under the picker names the tag your browser actually sent.

  The translations passed every check that can be made without reading — key sets, value types,
  placeholder sets, vue-i18n compiler hazards, Simplified/Traditional character bleed, term
  consistency, and full-width punctuation — and none of those reads a sentence. A missing space
  found in review is the reminder: **a native reader is the gate here**, and one is still welcome
  to correct what shipped.

- **[#2201](https://github.com/receptron/mulmoterminal/pull/2201)** — the grid and the roster are
  open the whole time, so their status words are seen more than any other string in the app, and
  they were the last hardcoded English on those surfaces. The four tables move into i18n in every
  locale. No new UI and no behaviour change; the header's buttons and chips are still their own
  question.

### Preview comes back where you were reading

- **[#2157](https://github.com/receptron/mulmoterminal/issues/2157)** — the editor and the tree
  came back to where you left them; the Markdown preview did not, and the reason was that nothing
  could SEE where you were. Its iframe is sandboxed with no `allow-same-origin` and the server
  sends `Content-Security-Policy: sandbox` besides, so the app cannot read the frame's scroll and
  the frame cannot run anything that would report it.

  The cheap way out is `allow-same-origin`, and it was not taken: the document is `marked`'s output
  with no sanitizer, and granting it an origin would put unsanitised markdown on the app's own
  origin permanently — resting on a promise never to add `allow-scripts` later. Instead the
  document the PANE embeds (and only that one — the new tab a clicked `.md` opens is unchanged) is
  served under `sandbox allow-scripts` with `script-src` naming a fresh nonce per response. One
  script runs: the one the server writes, which reports where you are and puts you back where the
  pane says. The file's own `<script>`, `onerror`, `javascript:` url and `<svg>` script carry no
  nonce and stay exactly as dead as before — checked in a browser against a document holding all
  four, beside a control that fires them when the policy is lifted. The document never gets an
  origin, so even a mistake in that policy cannot make it same-origin.

  The position rides the same memory as the caret: per cell within a session, per directory across
  a reload. It also survives the frame reloading on its own, which is what happens every time the
  file changes on disk — the agent working in that directory rewrites the file you are reading and
  you stay halfway down it instead of being thrown to the top. That holds whether the preview is
  the view that is up or the editor is: switch to the editor, let an agent rewrite the file behind
  it, switch back, and you are still where you were reading.

### The launcher brings a crashed server back

- **[#2162](https://github.com/receptron/mulmoterminal/issues/2162)** — `yarn dev` has restarted
  the backend after a crash for a long time; `npx mulmoterminal` exited with it. So the developer
  was protected and the user was not — and the user is the one who cannot fix it, because tmux is
  still holding every session while the only thing that serves them is gone. From a phone there was
  no way back at all. The launcher now supervises the server it started: a crash is restarted with
  a short backoff and the browser tab reconnects. A stop you asked for is still a stop — the
  `stop` command, the Stop button, Ctrl+C and `kill` all end it — and a server that never managed
  to bind is not restarted, because the reason it printed is the answer. Repeated failures give up
  rather than respawn forever. Not on Windows, where Node has no real signals: every way of
  stopping the server terminates it outright, so a stop cannot be told from a crash there and the
  launcher keeps the behaviour it had.

### A server left running now cleans up after itself

- **[#2167](https://github.com/receptron/mulmoterminal/issues/2165)** — the idle sweep that ends
  detached sessions ran **once, at server start**. On a server that stays up, a session that went
  detached after boot was not looked at again until the next restart, which made restarting the
  only way to tidy up. `sessionReapIntervalHours` re-runs it on a timer. **It defaults to `0` —
  off** — because an upgrade must not start ending sessions on a running server on its own. The
  predicate and the sweep itself are untouched; only the number of occasions it runs changed.

- **[#2183](https://github.com/receptron/mulmoterminal/issues/2177)** — and it was reachable only
  by editing `config.json`, which is the worst place for a setting whose default is "does
  nothing". Settings gains a stepper beside the idle-days one. The default is still `0`: this
  makes the setting **findable**, not enabled.

- **[#2189](https://github.com/receptron/mulmoterminal/pull/2189)**,
  **[#2199](https://github.com/receptron/mulmoterminal/issues/2184)** — then the copy beside it
  had to stop naming a time it could not know. The timer is armed once at boot and deliberately
  **not** re-armed when you save, or a stream of edits would reset the countdown forever — so
  between a save and a restart the **saved** cadence describes a future server and the running one
  describes this server, and the browser only ever saw the saved number. First every present-tense
  claim was removed; then the missing half was added, so the server reports the cadence it
  actually **armed** and the screen can say when.

- **[#2179](https://github.com/receptron/mulmoterminal/issues/2178)** — a session ended by the
  **timer** kept its settings file, because only the boot sweep had the follower that removes what
  an ended session left on disk. That file is not inert: a provider session's settings hold its API
  token, and they outlive the session, a rotation, and the provider being removed from the config.
  The condition is not exotic either — the timer is turned on precisely by someone whose server
  does not restart, so "until the next boot" is as long as it gets.

- **[#2194](https://github.com/receptron/mulmoterminal/issues/2193)** — arming a second schedule
  did not stop the first, so turning the cadence off left the old interval firing. Reproduced with
  fake timers before anything was changed.

### Two ways a session could be reached by the wrong name

- **[#2198](https://github.com/receptron/mulmoterminal/issues/2192)** — `tmux -t NAME` falls back
  to resolving by **prefix** when nothing matches exactly, and every target this repo built was the
  bare `mt-<id>`. So an id that is merely the beginning of a live session's name reached that other
  session — on `kill-session` as much as on `capture-pane`. It was reachable: the phone's
  screen-capture handler took a `sessionId` with no shape check, where its sibling transcript
  handler had one. Targets are now built exactly, and the id is checked at the door.

- **[#2190](https://github.com/receptron/mulmoterminal/issues/2181)** — "new terminal in this
  directory", from the phone, failed with *no working directory known* for any session that
  survived a server restart. tmux surviving a restart is the design, not an exception, so this
  happened on **every** restart — while the phone's own row displayed the directory it claimed not
  to know. Two answers to one question: the list asked the resolver that also reads the remembered
  cwds from disk, and this one callback asked only the live PTY table. The rule was right all along
  and the wiring handed it the wrong fact, which is why the pure spec over that rule stayed green
  through the bug.

### Fixes

- **[#2195](https://github.com/receptron/mulmoterminal/issues/2161)** — session state queued at
  shutdown never reached disk. Measured before anything was designed, against a control that
  drains first: a burst at exit goes **whole**, not partially — `process.exit` runs before the
  first `.then` gets a microtask, so the file is not even created. Shutdown now waits for the
  queued writes.

- **[#2166](https://github.com/receptron/mulmoterminal/issues/2164)** — `/api/git-status` polling
  had no concurrency control anywhere, so reads piled up and saturated the machine. One invariant —
  **one read per cwd at a time** — is held in two places: the server joins concurrent reads of one
  cwd, and the client suppresses only the polling **tick**, so a cwd change and an explicit refresh
  still get through. The helper is not a cache: an entry lives only while its run does, so nothing
  is served staler than a single call already was.

- **[#2197](https://github.com/receptron/mulmoterminal/issues/2196)** — and the join had a gap in
  front of it. The coalescing key was resolved with a real `rev-parse` **before** registering, and
  registration is what makes a caller joinable — so for the length of that lookup a caller was
  invisible, and a second one could miss the first entirely and start another full read. The key
  lookup is coalesced too, by the only thing that identifies a caller before `rev-parse` answers:
  the cwd.

- **[#2202](https://github.com/receptron/mulmoterminal/issues/2148)** — the Files pane restored its
  remembered expansions one directory at a time, serially. The ordering constraint is **between
  depths, not between siblings**, so the same listings are now fetched level by level. Nothing is
  cached and no request is removed — there are simply fewer waits.

### Internals

- **[#2169](https://github.com/receptron/mulmoterminal/issues/2158)**,
  **[#2174](https://github.com/receptron/mulmoterminal/issues/2158)**,
  **[#2185](https://github.com/receptron/mulmoterminal/issues/2158)** — `FilesPane.vue` had sat at
  the repo's file-length cap for four consecutive changes, each paying for its own room, which is a
  bad way to decide a design: the shape that fits is not always the shape that is right. The tree,
  the open file, and the reveal-and-finder each move to a composable. **The markup stays in the
  pane**, so the rendered DOM is identical by construction. What it buys beyond the line count is
  that decisions inside them became reachable without mounting a pane and holding a fetch open at
  the right moment — which is how the defects fixed in this release's Files work were found at all.

- **[#2176](https://github.com/receptron/mulmoterminal/issues/2168)** — `server/index.ts` was at
  the same cap with no room left. It is now the startup **order** and nothing else, each block one
  call. The two values the issue expected to be in the way turned out not to be: both are exports
  of the session registry, which exists so they can be imported without importing a boot module.

- **[#2200](https://github.com/receptron/mulmoterminal/issues/2170)** — nothing here had ever
  written into a PTY that stays alive. Every spec that spawned one handed it argv and waited for
  exit — a one-shot command — while the shape a cell actually uses is a shell started once and fed
  with `write()`. One spec now covers that. No production code changed. The issue framed the gap as
  Windows-only; it was every platform, and Windows is merely the leg with an open upstream report.

- **[#2175](https://github.com/receptron/mulmoterminal/pull/2175)** — a comment block described an
  exit-code contract with the wrong file name and a retry that does not happen. Found by a
  cross-review of the launcher change and by checking what it found. Comments only.

- **[#2188](https://github.com/receptron/mulmoterminal/issues/2187)** — `yarn format` failed on a
  clean tree. `docs/` holds **Liquid templates, not HTML**, and prettier has no Liquid parser: the
  file that failed was the one being protected by accident, and the file that parsed was the one
  prettier had already broken. Prettier now skips them.

## mulmoterminal@5.3.0 — 2026-09-19

> **Setup guide:** [5.3.0 — Search inside your files, and the pane remembers where you were](https://receptron.github.io/mulmoterminal/guide/en/v5.3.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.3.0.html))

### Search the contents of the open project

- **[#2143](https://github.com/receptron/mulmoterminal/pull/2143)** — the Files pane could find a
  file by NAME. It can now search what is inside them: matches grouped by file, the matching lines
  under each, and picking one opens the file with the cursor on that line. Literal by default, with
  toggles for regular expressions and for matching case; otherwise case is smart. In a git
  repository `.gitignore` applies and a file an agent created a moment ago is searched too; outside
  one no ignore file is read.

  A file with unsaved edits is searched from what is ON SCREEN rather than from disk — in literal
  mode. With the regex toggle on it is left out instead, with a note asking you to save it, because
  running a half-typed pattern over the buffer can freeze the page. Its stale matches from disk are
  dropped either way. Reachable from the pane's header button and from the `files-search` keymap
  action, which opens the pane first if it is closed.

- **[#2160](https://github.com/receptron/mulmoterminal/pull/2160)** — the results were a flat list
  of paths and line numbers, which is a list you have to open to read. What you typed is now
  emphasised in every line, the result you are on opens onto the lines around it, a line whose match
  falls past the edge of the row is scrolled to it, and the grouping shows the hierarchy rather than
  repeating the full path per row.

- **[#2163](https://github.com/receptron/mulmoterminal/pull/2163)** — the follow-up: the description
  of the context lines said something the implementation did not do, and a check that was nearly
  deleted during the work is now pinned by a test instead of by memory.

### An open Markdown view follows the file on disk

- **[#2147](https://github.com/receptron/mulmoterminal/pull/2147)** — a `.md` open in **Preview**
  only changed when you reloaded the browser, which is the reload you do most while an agent writes
  a plan beside you. The preview now follows the file. The editor already did, through a write hook
  and a thirty-second version check; this puts the rendered view on the same footing.

### The Files pane remembers where you were

- **[#2144](https://github.com/receptron/mulmoterminal/pull/2144)** — the pane restored the open
  file and the expanded tree but not WHICH VIEW was up, so reading a `.md` in Preview ended at every
  reload and every walk of the zoom to another cell. The mode is remembered per cell within a
  session and per directory across a reload. It comes back only over the same file and only while
  that file is still Markdown the server serves as text — a `.md` since replaced by a binary opens
  in the editor rather than as a blank iframe.

- **[#2156](https://github.com/receptron/mulmoterminal/pull/2156)** — and not only which file: the
  line at the top of the editor, the line the cursor was on, and the tree's scroll. The caret is
  kept as a LINE, not a pixel offset, because the pane is often a different width next time and a
  wrapped paragraph puts the same `scrollTop` elsewhere in the text; a remembered line past the end
  of a file that has since been shortened lands on the nearest real line.

  The top line is remembered beside the caret for a reason found by driving a browser: **scrolling
  moves neither the selection nor the caret**, so a reader who never clicks has a caret on line 1
  while reading line 130 — and restoring the caret alone put them back at the top of a file they
  were in the middle of. Both are carried across a re-read of the same file too, so the
  thirty-second version check no longer moves the reader.

  Not included: the Markdown preview's own scroll position. Its iframe is sandboxed — no
  `allow-same-origin`, no `allow-scripts` — and the server sends `Content-Security-Policy: sandbox`
  besides, so the app cannot read the position and the frame cannot report it. Making it readable is
  a security decision, tracked in [#2157](https://github.com/receptron/mulmoterminal/issues/2157).

### The pane stops lying while it reads, and paints what it saw last time

- **[#2150](https://github.com/receptron/mulmoterminal/pull/2150)** — `roots` carried two facts in
  one value, so an empty array meant both "nothing has been read" and "the directory is empty", and
  the template rendered the second over the first. For the whole of the root listing round trip the
  pane asserted a fact it had not learned — and `teardown()` reopened that window on every re-root,
  which is why it showed while walking the zoom. A directory that has not been read now says
  `Loading…`, and a read that fails shows the error rather than a tree it cannot vouch for.

- **[#2153](https://github.com/receptron/mulmoterminal/pull/2153)** — the wait itself. The root
  listing of each directory is kept and painted on the next visit, then replaced by what the server
  says. A directory expanded while the real listing is still coming is carried across the swap, or
  the tree would collapse under the user a round trip after they clicked it. A painted cache is
  dropped when the read FAILS: it was a guess, and a stale tree under an error reads as if it were
  not.

- **[#2151](https://github.com/receptron/mulmoterminal/pull/2151)** — no behaviour change: the row
  context menu moved into its own composable to make room in a file at the repo's line limit. The
  lift was proved rather than argued — a differential harness compared the rendered menu, its
  position, the focused element and the pane's emits across a grid of openings before and after, and
  the two captures are identical.

### Fixes

- **[#2134](https://github.com/receptron/mulmoterminal/pull/2134)** — a route about one session
  answered about whatever directory the request happened to carry, rather than about that session's
  own ([#2133](https://github.com/receptron/mulmoterminal/issues/2133)).

- **[#2155](https://github.com/receptron/mulmoterminal/pull/2155)** — `test_windows` failed
  intermittently on one case that asks the real OS for a port's owner. The failing runs took exactly
  the production lookup timeout: on a loaded Windows runner, starting PowerShell costs more than
  that, and the lookup then answers "could not ask", which is correct of it and red in a test that
  is about the shape of the answer. The two real-OS cases now pass their own timeout and leave the
  product's where it belongs.

### Documentation and CI

- **[#2138](https://github.com/receptron/mulmoterminal/pull/2138)**,
  **[#2141](https://github.com/receptron/mulmoterminal/pull/2141)**,
  **[#2146](https://github.com/receptron/mulmoterminal/pull/2146)** — the guide ships a sitemap; the
  front page no longer calls itself "Home"; four pages that served untitled have titles; the
  Japanese pages declare Japanese rather than English; and there is an `llms.txt` for summarisers.

- **[#2145](https://github.com/receptron/mulmoterminal/pull/2145)** — CI runs the suite in shards
  and skips what a change cannot reach, so a docs-only change no longer waits on the whole matrix.

- **[#2152](https://github.com/receptron/mulmoterminal/pull/2152)** — two files had landed
  unformatted, so `yarn format` on a clean checkout produced a diff nobody had made. Whitespace
  only: the JSON parses to the same object and the HTML is identical with whitespace stripped.

### Dependencies

- **[#2118](https://github.com/receptron/mulmoterminal/pull/2118)**,
  **[#2135](https://github.com/receptron/mulmoterminal/pull/2135)**,
  **[#2139](https://github.com/receptron/mulmoterminal/pull/2139)** — dependency updates.

## mulmoterminal@5.2.0 — 2026-09-18

> **Setup guide:** [5.2.0 — Drag the roster, and every agent gets a summary](https://receptron.github.io/mulmoterminal/guide/en/v5.2.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.2.0.html))

### The cockpit roster reorders by dragging

- **[#2129](https://github.com/receptron/mulmoterminal/pull/2129)** — the roster could only be
  reordered a step at a time: the ⋮ menu on a row and the ◀▶ buttons on a tile both swap with the
  neighbour, so moving a row across a long list meant pressing the same control repeatedly. Each row
  now carries a drag handle and can be dropped at any position.

  Manual sort only, and for a reason rather than for simplicity: `auto` and `priority` recompute the
  order whenever a cell's status changes, so a hand-placed row would be undone by the next
  recomputation. The ⋮ menu and the tiles' ◀▶ remain — this is an added gesture, not a replacement,
  and the ⋮ stays the KEYBOARD route, which a drag cannot be (the handle is `aria-hidden` for that
  reason). The order is still one flat list, so the tiled grid re-orders with the roster.

### Every agent now has a roster summary, not just Claude

- **[#2128](https://github.com/receptron/mulmoterminal/pull/2128)** — the roster's `summary` line was
  blank for every cell that was not Claude. It shows the `ai-title` Claude Code writes into its own
  transcript, and no other agent writes an equivalent, so six of the seven hosted agents had a gap
  where "what is this cell about" belongs.

  Each agent now answers from its OWN store — the same label its history list already shows. codex,
  cursor, Antigravity and grok answer with the prompt the session was opened with; copilot and muse
  answer with the summary they write for themselves, which they rewrite as the conversation goes and
  which is therefore never cached. The value is carried as its own field rather than folded into
  `aiTitle`, which is managed in memory and holds the `/clear` sentinel.

  The line stands down when it would only restate the `prompt` row beneath it — a cell that has had
  one turn — and that rule is written as the two cases it MAY hide rather than as a list of shapes to
  exclude, after three review rounds each found a different pair of strings the earlier form got
  wrong.

  Verified against the real stores rather than fixtures alone: over 400 codex rollouts the reader
  agreed with codex's own listing 399 times and disagreed none, and agy and grok agreed on every
  conversation present. muse is the exception and is worth stating — its index on the machine this
  was written on has the right columns and no rows, so its value semantics rest on fixtures.

### A macOS keymap spelling that loads and never fires

- **[#2127](https://github.com/receptron/mulmoterminal/pull/2127)** — `"Cmd+Shift+P"` loads, shows in
  Settings as bound, and never fires on macOS: while Cmd is held a Mac browser reports the UNSHIFTED
  character, so the keystroke arrives as `p` and the binding waits for a `P` that never comes.
  `"Cmd+Shift+p"` fires on the identical keys. The difference is the spelling in the file, not what
  you press.

  `validateKeymap` now warns on that shape and names the lowercase spelling, for an action and for a
  `send` entry alike. Deliberately non-fatal: the same entry is CORRECT for a Windows or Linux
  browser, where `Meta+Shift+P` really does report `P`, and a Mac browser against a Linux host is a
  normal setup here — the server cannot know which browser will connect. Matching itself is unchanged
  and stays case-sensitive.

### The samples this repo ships are now validated

- **[#2131](https://github.com/receptron/mulmoterminal/pull/2131)** — every fenced `json` block under
  `docs/guide/**` and in a bundled skill that carries a `keymap` is parsed and passed through the
  same validator the server runs at startup, with WARNINGS failing as well as errors. The release
  checklist had required this all along and nothing executed a checklist: while #2127 was being
  written the guide was handing readers `Cmd+Shift+A` in both languages — the exact spelling the
  section beneath it calls dead on macOS. It earned its place immediately, catching the same shape in
  this release's own setup guide before it shipped.

## mulmoterminal@5.1.0 — 2026-09-18

> **Setup guide:** [5.1.0 — Walk the grid from the keyboard](https://receptron.github.io/mulmoterminal/guide/en/v5.1.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.1.0.html))

### Move the keyboard cursor across the tiled grid

- **[#2120](https://github.com/receptron/mulmoterminal/pull/2120)** — two new keymap actions,
  `focus-next` and `focus-prev`, walk the **keyboard cursor** one cell along the on-screen order
  while the grid is **not** zoomed. They are the un-zoomed counterpart of `zoom-next` / `zoom-prev`,
  which move the enlargement and only work while a cell is enlarged; until now the only way to reach
  a neighbouring cell in the tiled grid was the mouse. The walk switches page at the edge (reusing
  the same reveal `next-attention` uses), stops at the ends rather than wrapping, and skips an empty
  launch cell, where focusing would do nothing visible and read as a dead key.

  Deliberately **not** state-dependent: a key bound to both `zoom-next` and `focus-next` still
  resolves to `zoom-next` alone, because the resolver takes the lowest-ranked bound action and
  stops — and the keymap validator warns that the other never fires. Binding one key to both pairs
  and choosing by zoom state would be a change to the shared resolver, not to these actions.

  One pre-existing behaviour changed with it: switching page now **drops the selection when the cell
  holding it leaves the screen**. That came out of review — a page-tab click left the cursor on a
  terminal nobody could see, so the walk went straight back to the page just left. It is read by
  `zoom-toggle`, `next-attention` and `terminal-new-here` as well.

  Shortcuts remain opt-in with no defaults, so nothing is bound until you ask for it.

### The cockpit roster was blank for every codex cell

- **[#2122](https://github.com/receptron/mulmoterminal/pull/2122)** — the roster's
  `summary` / `prompt` / `reply` rows were empty on a codex cell while the Claude cell beside it was
  filled. `GET /api/session/:id` accepted `?agent=`, but that parameter decided only where the two
  header badges were read from; the prompt and the reply still came from Claude's per-project
  transcript whatever the cell was running. Codex mints its own session id and writes its rollout
  under `$CODEX_HOME`, so there was no file at that path and the row came back empty. The route now
  asks each agent's own log, through a reader that was already agent-branched — so **cursor** cells
  gained the same rows, and an agent whose log has no reader yet answers with nothing rather than
  with Claude's transcript under its name.

  Two things came out of the cross-review on it. The **per-poll cost**: resolving a codex cell's
  rollout walks every day directory under `$CODEX_HOME/sessions` synchronously, and the roster now
  did that twice per cell per poll on the thread that drives every terminal. The lookup is
  remembered, re-checked against the disk because codex prunes, never remembered for a rollout that
  does not exist yet, and bounded. And the **rule was applied at one site of three**: the work phase
  and the session title were still read from Claude's transcript for every agent, which on a
  colliding id put Claude's own title on another agent's roster row. Claude's transcript is now read
  only for Claude.

  The `summary` line stays blank for every agent but Claude — that value is the title Claude Code
  writes into its own transcript and no other agent writes an equivalent
  ([#2123](https://github.com/receptron/mulmoterminal/issues/2123) weighs what to do instead).

## mulmoterminal@5.0.1 — 2026-09-18

> **Setup guide:** [5.0.1 — An ended session says which agent it was](https://receptron.github.io/mulmoterminal/guide/en/v5.0.1.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.0.1.html))

### An ended grok, muse or Antigravity session said the wrong thing

- **[#2119](https://github.com/receptron/mulmoterminal/pull/2119)** — the Conversation pane tells
  you when an agent's conversation lives somewhere it cannot read yet, which is the useful answer
  for grok, muse and Antigravity. It decided that by asking what the cell was RUNNING — the live
  process, or what tmux reported the pane's command to be — and both are gone once a session ends.
  From that moment those sessions were told **"nothing written to this session's transcript yet"**,
  a different sentence and a false one: the conversation exists, this host cannot read it. The
  phone's conversation view said the same, through the same resolver.

  The pane now asks the agents' own records instead, and only when no reader found a transcript and
  the process could not say: Antigravity and muse from the log MulmoTerminal already keeps of which
  conversation each session runs, grok from its session directory, because a grok conversation is
  filed under the id the session already has. A live cell answers from its own process exactly as
  before and pays none of it.

  Reading those three for real is [#1822](https://github.com/receptron/mulmoterminal/issues/1822);
  this is about which sentence you get until then.

## mulmoterminal@5.0.0 — 2026-09-18

> **Setup guide:** [5.0.0 — Read the conversation, not the screen](https://receptron.github.io/mulmoterminal/guide/en/v5.0.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v5.0.0.html))

**Nothing breaks.** No config key changed meaning, no path moved, and nothing that was set up stops
working. The major number marks what the release is *for*.

### Read a session's conversation instead of its screen

A Claude cell runs on the terminal's **alternate screen**, which keeps no scrollback. What scrolled
past was not hidden — it was gone, and the only way back to something an agent said an hour ago was
to ask it again. The phone has had a conversation view since 4.10.0 ([#1275](https://github.com/receptron/mulmoterminal/issues/1275)
→ [#1751](https://github.com/receptron/mulmoterminal/issues/1751)); the browser had nothing, and
neither could go back further than one window.

- **[#2114](https://github.com/receptron/mulmoterminal/pull/2114)** — a **Conversation pane**.
  Enlarge a cell, press the speech-bubble button, and the terminal steps aside for the session's own
  transcript: **one frame per speaker** (named — "You" and "Claude"), the reply **rendered as the
  markdown it is** — headings, lists, tables, fenced code — and each run of tool calls **folded to a
  single line** saying what ran (`Bash · Read · Edit`), openable when the output is what you want.
  What *you* typed is left as typed, because a prompt beginning with `#` is a prompt, not a heading.
  **Scrolling up keeps going**, a page at a time, to the session's first turn, and your place is kept
  as pages arrive above you. It is a **snapshot** rather than a live tail — the terminal beside it is
  the live view — with a reload in its header.

  Under it, `sessionTranscriptPage` adds a **cursor** to the reader the phone already used, and
  `sessionTranscriptView` became that call with the cursor dropped, so both surfaces read through one
  path rather than two that can drift. The cursor is the byte offset of the **oldest turn the view
  shows**: two separate rules trim turns from the front — the fold's line budget and the byte cap —
  and following only the first silently skipped everything the second dropped, while still ending
  tidily at the head. Walking the real transcripts on this machine is what found it. The cursor also
  **names the source that minted it**, so a walk whose answering agent changes midway cannot be
  handed another agent's newest page.

  Claude, Codex, Cursor and Copilot can be read. Cursor's tool **results** are missing and Copilot
  has no tool rows at all — because neither writes them. Grok, Muse and Antigravity say plainly that
  their conversation lives somewhere no reader here can read yet ([#1822](https://github.com/receptron/mulmoterminal/issues/1822))
  rather than looking empty, and a conversation ended with `/clear` says that instead of showing the
  one you ended.

- **[#2117](https://github.com/receptron/mulmoterminal/pull/2117)** — three things found in review
  after the pane merged. A **link in a reply opens in a new tab**: clicking one used to navigate the
  whole single-page app away, taking every live terminal, open pane and unsaved editor buffer with
  it. A **remote image is no longer fetched** — an `<img>` fetches the moment it is on screen, so a
  reply carrying one told that host who opened the pane and when, and replies are written by agents
  that read the web and other people's repositories; the URL becomes a link that fetches when a
  reader opens it, while `data:` and same-origin images are still drawn. The rule behind that one is
  stated as **which attributes each element may keep**, because the first two attempts at banning
  what fetches were each one shape short: `srcset`, a `<source>` inside a `<picture>`, `<video
  poster>`, `<audio src>`, `<track src>`, `<input type="image">`, a CSS `background-image`, `<table
  background>` and — surviving even a flat permitted-list — an SVG `<image href>` all reach the
  network, and all survive `marked` + DOMPurify's defaults. And a **read that failed while scrolling
  back says so**, rather than reporting that you have reached the beginning of the conversation.

## mulmoterminal@4.27.0 — 2026-09-17

> **Setup guide:** [4.27.0 — Open a file by name in the Files pane](https://receptron.github.io/mulmoterminal/guide/en/v4.27.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.27.0.html))

### The Files pane can open a file by name

Asked for on [#2099](https://github.com/receptron/mulmoterminal/issues/2099): the tree opens one
directory at a time, so a file whose name you know but whose directory you do not takes as long to
reach as one you are browsing for.

- **[#2102](https://github.com/receptron/mulmoterminal/pull/2102)** — a **search button** in the
  Files pane's header opens a finder over it. Type part of a name or a path and it narrows every
  file in the project; the match is fuzzy, so `fpane` finds `src/components/FilesPane.vue`, and
  the ranking prefers an unbroken run in the file's own **name** over the same characters strewn
  through the directories above it. Arrows and Enter pick one, and it opens **with the tree
  expanded down to it** — the neighbours are then one click away, which is why picking is a reveal
  and not just an open. The candidates come from `git ls-files`, so what `.gitignore` excludes is
  never offered; a directory that is not a repository is walked instead, and the panel says so
  rather than letting a reader conclude their ignore file was ignored. A project larger than the
  cap is cut, and the panel says that too. There is also a new **`files-find`** keymap action,
  which opens the pane first when it is closed — unbound by default, because `Cmd+P` is the
  browser's Print and no other key is anyone's habit.

### The character under the cursor is readable on a light theme, and a theme can set the cursor colours

Reported on [#2097](https://github.com/receptron/mulmoterminal/issues/2097): on Daylight, Solarized
Light and any custom theme extending them, the cursor was a dark block with a black character drawn
on it — the one character you were looking at was the only unreadable one on screen. xterm paints
the cursor cell as a `cursor`-coloured block with the glyph in `cursorAccent`, and no built-in theme
set the second, so xterm's own default of black applied. There was also nowhere to set the pair
globally: only a per-directory `.mulmoterminal.json` accepted it, so one cursor colour meant one
such file in every project in use.

- **[#2098](https://github.com/receptron/mulmoterminal/pull/2098)** — every built-in theme now
  states `cursorAccent`, as its own background, so the cursor reads as an inverted cell. A custom
  theme derives the same pair from `--term-fg` and `--bg-base` rather than inheriting the cursor of
  the built-in it `extends` — which is what left a light theme extending a dark one unreadable
  however the built-ins were fixed. And a new **`themes[].term`** block states the xterm palette
  outright, in the key set a directory's `colors` block already takes, so the cursor pair, the
  selection foreground and the 16 ANSI colours can be set once for the whole app. The 16 had no CSS
  variable at all before this, so changing a single red meant giving up `extends` entirely.
  Precedence runs widest to narrowest: what `extends` names, then what `colors` implies, then
  `term`, then the directory's own `colors`. A key outside a block's vocabulary drops that theme
  entry whole, as it already did for `colors` — `term` takes xterm names, `colors` takes CSS
  variables, and the two are not interchangeable. Documented in the
  [Configuration guide](https://receptron.github.io/mulmoterminal/guide/en/config.html#theme-term).

### A Windows render flake stopped blocking unrelated pull requests

The three rasterising cases in `shapescriptRenderTool.spec.ts` failed on about 40% of Windows daily
runs, and at least once on `windows-pr` — a required check — so a pull request with nothing to do
with rendering could be blocked by it ([#2095](https://github.com/receptron/mulmoterminal/issues/2095)).
Three rounds, because the first two treated the symptom:

- **[#2096](https://github.com/receptron/mulmoterminal/pull/2096)** — the cause was never in this
  repository. `@mulmoclaude/shapescript-plugin` gave every phase of a render an explicit budget
  except the navigation, which kept Puppeteer's 30s default. A retry bridge was added here as a
  stopgap, with its own constant saying to delete it once the upstream fix shipped.
- **[#2101](https://github.com/receptron/mulmoterminal/pull/2101)** — the upstream fix
  (`@mulmoclaude/shapescript-plugin@6.2.0`, 60s for that navigation) landed and the bridge came out,
  as #2096 said it would. Verified in the **published artifact** rather than assumed.
- **[#2109](https://github.com/receptron/mulmoterminal/pull/2109)** — still red at 60s, two of three
  cases over a minute. A budget that has been raised twice and failed twice is not a budget problem:
  these cases rasterise in a real browser, and a CI runner is not where that belongs. They no longer
  run there, and the reason is stated where the skip is.

### A headless preview run is bounded end to end, not one phase at a time

`headlessPreview` gives every wait an explicit budget out of `LIMITS`, and the navigation that
starts one had been left on Puppeteer's 30s default — six times the budget of the line below it, in
a file whose whole discipline is choosing these numbers
([#2103](https://github.com/receptron/mulmoterminal/issues/2103)).

- **[#2104](https://github.com/receptron/mulmoterminal/pull/2104)** — gave the navigation a budget
  of its own.
- **[#2105](https://github.com/receptron/mulmoterminal/pull/2105)** — CodeRabbit's comment on #2104
  arrived after it merged and was right: the retry loop could still spend 45s against a documented
  30-second aggregate, because #2104's test pinned `attempts × navigateMs`, an arithmetic identity
  about ONE phase dressed up as a bound on the loop. The budget now covers the whole loop.

### The Collections header button syncs a Google Calendar collection

The shared collection plugin offers one header button with two labels — "Refresh" for a schema
declaring `ingest`, "Sync" for one declaring `googleCalendar` — and posts to the same route either
way. This host only ever answered the first, so every press on a calendar collection came back
`400 collection '<slug>' is not a feed (no ingest config)`, and nothing lets a host hide the button.

- **[#2111](https://github.com/receptron/mulmoterminal/pull/2111)** — the host arm lives in each
  host's repository, so bumping the plugin brought the button and nothing behind it. The wire shape
  both arms answer now lives in `common/`, where the other cross-host collection shapes already are
  ([#2108](https://github.com/receptron/mulmoterminal/issues/2108)).

### Also in this release

- **[#2110](https://github.com/receptron/mulmoterminal/pull/2110)** — the documentation site is
  served at `www.mulmoterminal.com`, the one host it can currently be reached on over HTTPS. GitHub
  issued a certificate for `www` and has never issued one for the apex, whose request has sat at
  "will begin shortly".
- **[#2113](https://github.com/receptron/mulmoterminal/pull/2113)** — third-party libraries and
  development tools moved to newer patch and minor versions.

## mulmoterminal@4.26.0 — 2026-09-17

> **Setup guide:** [4.26.0 — The launcher no longer waits forever on "already running"](https://receptron.github.io/mulmoterminal/guide/en/v4.26.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.26.0.html))

### A launcher that printed "already running" and then waited for an answer nobody could give

Reported from Windows ([#2090](https://github.com/receptron/mulmoterminal/issues/2090)): started
from a wrapper with its output redirected to a log file and no console window, `npx mulmoterminal`
printed the second-instance notice and then did nothing — the port never bound, nothing further
logged, the process alive for over ten minutes, on two separate days. No MulmoTerminal was running
either time. Two independent faults had to line up, and each is fixed on its own.

- **[#2091](https://github.com/receptron/mulmoterminal/pull/2091)** — the blocking half, and not
  the branch the report suspected. The launcher asks *"start another one anyway?"* only when a
  terminal is attached, but **`process.stdin.isTTY` answers "is there a terminal", not "is there a
  person"**: a wrapper that redirects stdout and stderr while leaving stdin alone gets a console
  nobody can type into, so the question was real and the answer never came. The report's own log
  identified it — the "already running" line arrives without the `[mulmoterminal]` prefix and
  without the note that follows it in the non-TTY branch, which is `readline` writing the prompt
  rather than the launcher logging a warning. There is no test that reliably separates a terminal
  from a person, so this adds none: a start-up question now carries a **deadline**, and running out
  of time means exactly what having nobody to ask has always meant — say so and carry on, because a
  script that asked for a server should get one. Every call site already had an answer for the
  no-terminal case, so each routes the new outcome into its own. A second, quieter ending was fixed
  with it: an EOF on stdin made `readline` drop the question and the launcher exit having neither
  started a server nor said why. Review found a defect in the fix itself, which is the reason to
  mention it: **Ctrl+C and Ctrl+D at that prompt** briefly meant *start it anyway*, handing the
  second instance to a user trying to decline one. A closed prompt now declines, as it did before,
  and a test fails if that inverts again.
- **[#2092](https://github.com/receptron/mulmoterminal/pull/2092)** — the half that made it
  permanent. `~/.mulmoterminal/instances/<pid>.json` survives a hard kill by design, and the reader
  that cleans it up asked only whether **some** process holds that id. Windows hands an id out again
  once its owner exits (`svchost.exe` the first time, `csrss.exe` the second), so the dead server
  looked alive at every start from then on. The repository had already written this down twice —
  `bin/port-owner.js` (*"the pid is alive — says nothing … pids get reused"*) and `bin/stop.js`
  (*"A LIVE PID IS NOT AN IDENTITY"*, which answered it for signalling in #1820 and left the
  registry alone). The launcher now asks the kernel who owns the port the entry registered, and
  **deletes entries it can positively disprove** — which also repairs the readers that cannot ask,
  since the file is simply gone by their next read. There is no boot race to lose: the entry is
  written from inside the server's `listen` callback, so its port is bound before the file exists.
  A lookup that could not be made keeps the entry, deliberately the opposite of `stop`'s
  fail-closed check: losing the second-instance warning is worse here than keeping a line that may
  be stale, where signalling a stranger's process is worse than not signalling one. Two more came
  out of review, both able to erase a **live** server's entry: a file whose name disagrees with the
  pid inside it deleted the wrong entry (such a file is now ignored, since no writer produces one),
  and a lookup that could not be **started** at all — a `powershell.exe` policy forbids running —
  answered "nobody is listening" rather than "could not ask". The lookup's timeout was also sized
  for `lsof` and too tight for PowerShell, which would have left the reported case silently
  unfixed; a real-OS test now pins that PowerShell's no-match is an answer, on Windows CI.

### The ShapeScript view header stacks, and the three Download buttons become one menu — `@mulmoclaude/shapescript-plugin@6.1.0`

- **[#2087](https://github.com/receptron/mulmoterminal/pull/2087)** — in a narrow pane the
  `presentShapeScript` header put the title and six buttons on one line: a CJK title, which has no break opportunity, was squeezed into a one-glyph column and the buttons
  ran off the right edge. The title now sits on its own line (one line, ellipsised) with the
  toolbar under it, sized to MulmoClaude's chrome-row standard and wrapping rather than
  overflowing. **Download USDZ / GLB / STL** collapse into one **Download** menu whose items carry
  a hint of what each format is for (AR Quick Look, web and game engines, 3D printing). The menu
  is a plain disclosure: Escape and a picked format close it and return focus to the trigger, an
  outside click closes it — tested with `composedPath()`, so it works inside this host's
  shadow-root PluginFrame — and it stays inside the pane at any width
  ([receptron/mulmoclaude#3187](https://github.com/receptron/mulmoclaude/pull/3187)). Host code is
  unchanged; the bump and the refreshed lockfile are what deliver it.

### Also in this release

- **[#2093](https://github.com/receptron/mulmoterminal/pull/2093)** — `README.ja.md` and
  `README.zh.md`, with a language row at the top of `README.md`. Prompted by submissions to
  HelloGitHub and ruanyf/weekly, both written in Chinese, which send readers to a README that was
  English only. Deliberately **not** a full translation of a 2,200-line file: they cover the part
  where the decision to use it gets made — the demo, why you would want it, and install and run —
  and each says so at the end and points back to the English README and the guide. Facts were
  checked against the code rather than the prose.
- **[#2088](https://github.com/receptron/mulmoterminal/pull/2088)** — `docs/CNAME`, so the built
  Pages artifact carries the custom domain. Pages builds through the workflow here, which means the
  uploaded artifact is what GitHub serves, and nothing in it named the domain — leaving the
  certificate stuck and `https://mulmoterminal.com` presenting the `*.github.io` certificate.
- **[#2089](https://github.com/receptron/mulmoterminal/pull/2089)** — dependency updates, plus the
  shared preview's message listener moved into its own module and scoped to the frame currently on
  screen, so a replaced or unloaded preview frame's messages are no longer processed.

## mulmoterminal@4.25.0 — 2026-09-15

> **Setup guide:** [4.25.0 — Start without Claude Code, and read a codex, cursor or copilot conversation on the phone](https://receptron.github.io/mulmoterminal/guide/en/v4.25.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.25.0.html))

### Start without Claude Code, by declaring the agent you do have

- **[#2084](https://github.com/receptron/mulmoterminal/pull/2084)** — `npx mulmoterminal` exited
  with *"Claude Code CLI not found"* on a machine that had only Codex or GitHub Copilot CLI, so
  those users never reached the app at all — though the server needs none of the agents to start
  ([#2082](https://github.com/receptron/mulmoterminal/issues/2082)). **Claude Code remains the
  default when nothing is declared**, deliberately: it is what nearly every install runs, and
  starting silently on another agent would leave a user guessing which one answered. Declaring one
  — `npx mulmoterminal --agent codex`, or `{ "defaultAgent": "codex" }` in the global config, the
  flag winning and never written back — points the start-up check at that agent's binary and opens a
  **new** cell's Agent Picker on it. A declared agent is still required: naming one you do not have
  stops start-up with a reason, which beats an empty grid. The care went into a distinction the
  codebase already had and could have lost: **"default agent" names two things**, and only one is a
  preference. An ABSENT `agent` field is the persisted cell and wire format meaning claude — 22
  sites compare against that literal — and pointing those at the new setting would have relaunched
  every saved Claude cell as something else. The setting is resolved only where a session is
  CREATED, and a spec goes red if `storedCellAgent` ever consults it. The flag travels on argv
  rather than in the environment, because the server hands its environment to every PTY it spawns —
  the shape of [#955](https://github.com/receptron/mulmoterminal/issues/955) and
  [#1857](https://github.com/receptron/mulmoterminal/issues/1857).
- The same PR fixes a bug that was hitting **current Claude Code users**: the start-up check looked
  for the literal name `claude` on `PATH` while the app runs whatever `CLAUDE_BIN` points at, so a
  working install outside `PATH` was refused start-up and told to install what it already had.

### The phone's conversation view reads codex, cursor and copilot

The phone's terminal detail page shows a conversation as TURNS rather than the raw screen. Until now
that was claude only. Three more agents land here, each read from its own store and each measured
over every transcript on the machine rather than sampled — which is what the first of them exists to
warn about ([#1822](https://github.com/receptron/mulmoterminal/issues/1822)).

- **[#2078](https://github.com/receptron/mulmoterminal/pull/2078)** — codex, plus the skeleton the
  rest land on and a new **`not-supported`** status. Each source is asked whether IT holds the
  session, in order, and **the agent is never asked to choose the reader**: a claude session that
  outlived a server restart reports its agent as `shell`, so a reader picked by agent would lose the
  view on exactly those cells. Counting the whole store rather than sampling one rollout is what
  found that codex has **two** tool families — `custom_tool_call` appears in 52% of rollouts and a
  reader knowing only `function_call` silently omits the commands — and that the output field is a
  string in one place and an array in another, in both families.
- **[#2081](https://github.com/receptron/mulmoterminal/pull/2081)** — cursor. Its prompt arrives
  wrapped in `<timestamp>` / `<user_query>` and the marker is not escaped, so the unwrapper takes
  first-open to LAST-close; its `tool_use.input` is an object where codex's is a string. **A cursor
  turn shows which tools ran but never what they answered**: measured over all 35 transcripts, it
  records no tool results anywhere. That store is small and mostly this project's own probes, which
  is why an unrecognised content block renders a visible `unknown` row rather than nothing.
- **[#2083](https://github.com/receptron/mulmoterminal/pull/2083)** — copilot, and the first source
  that is not a FILE. Its conversation is a sqlite table whose shape is declared rather than
  guessed, so `TranscriptSource` became a union: a file source reads a byte window off a tail, a
  query source runs `ORDER BY turn_index DESC LIMIT n`, and the two meet at the SCAN so the line
  budget, the byte cap and the eviction rule stay in one place. **A copilot turn shows no tools at
  all** — the table that would hold them is empty even for sessions that demonstrably ran some. The
  read is scoped to the working directory inside the SQL, because copilot keeps one store for the
  whole machine and an id alone would put another project's conversation in the cell.

grok, muse and antigravity answer `not-supported` rather than an empty view — the honest answer for
an agent whose record shapes could not be counted, because no session of any of them exists on this
machine.

### Fixes

- **[#2077](https://github.com/receptron/mulmoterminal/pull/2077)** — a terminal cell went blank and
  stayed blank after Chrome restarted its GPU process. xterm's WebGL renderer loses its texture
  atlas on a context loss and nothing rebuilt it, so the glyphs never came back
  ([#2076](https://github.com/receptron/mulmoterminal/issues/2076)).
- **[#2086](https://github.com/receptron/mulmoterminal/pull/2086)** — a Windows `PATH` entry written
  with quotes, `"C:\p\node_modules\.bin"`, survived the filter that keeps a run script's injected
  directories out of a PTY, because the filter compared the quoted spelling while the search
  dequotes before looking inside. A cell could inherit tooling the user never installed. The fix
  follows the search and is therefore Windows-only: on POSIX nothing dequotes and a directory may
  legally be named with quotes, so stripping them there would drop a `PATH` entry the search would
  have used. Found by Codex during the cross-review of a PR that was closed as superseded.

### Internal

- **[#2080](https://github.com/receptron/mulmoterminal/pull/2080)** — cursor and copilot were added
  recently and written from their siblings' files, so the same rules were copied rather than shared.
  Sharing them closes 6 of the 16 open `jscpd/duplicate-code` alerts, and adopts `spawnOpener.ts` —
  a shared helper that had existed all along, never wired up, whose own header warned that two
  copies "drift one fix at a time".
- **[#2075](https://github.com/receptron/mulmoterminal/pull/2075)** — dependency updates.

### `manageShapeScript` asks for the gallery's CC BY 4.0 agreement — `@mulmoclaude/shapescript-plugin@6.0.0`

- **[#2079](https://github.com/receptron/mulmoterminal/pull/2079)** — a public model in the Shapes
  gallery on mulmoserver is licensed under CC BY 4.0
  ([receptron/mulmoserver#269](https://github.com/receptron/mulmoserver/pull/269)), and the tool
  now asks the way the gallery's own editor does: `publish` of a public post, an `update` that makes
  a draft public, or an edit of a public post with no license yet needs `acceptLicense: true` — the
  user's explicit agreement, which the tool's prompt tells the agent to ask for and never to pass on
  its own — and is refused before any upload without it. A draft needs none. A post with
  `license: null` from `get` / `getList` was published before the gallery asked and grants nothing;
  the prompt says not to present such a model as reusable
  ([receptron/mulmoclaude#3180](https://github.com/receptron/mulmoclaude/pull/3180)). This host's
  adapter now stamps `licenseAcceptedAt` as a server time beside a grant on create and on the
  first-agreement update, drops it when the stored post is licensed already, and pins the published
  state in the update precondition so a concurrent unpublish cannot get a draft licensed — the
  writer-contract change that made the plugin a major.

## mulmoterminal@4.24.0 — 2026-09-15

> **Setup guide:** [4.24.0 — One tool for the gallery, and two more ways out of a ShapeScript result](https://receptron.github.io/mulmoterminal/guide/en/v4.24.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.24.0.html))

A ShapeScript release. The gallery tool an agent calls is now **one tool with an `action`** rather
than a publish-only one, so a model can be updated, deleted and listed from the cell that made it —
and a result you are looking at can leave as a **GLB** or an **STL** as well as a USDZ.

**One thing to know before upgrading:** `manageShapeScript` REPLACES `publishShapeScript`, which is
gone. Nothing you configure names it — but a saved prompt, a skill or a note of your own that tells
an agent to "call publishShapeScript" now names a tool that does not exist, and should say
`manageShapeScript` with `action: "publish"` instead.

### Download GLB and STL from a ShapeScript result; Copy moves to the source bar — `@mulmoclaude/shapescript-plugin@5.1.0`

- **[#2074](https://github.com/receptron/mulmoterminal/pull/2074)** — the `presentShapeScript` view
  offers **Download GLB** (binary glTF, for the web and game engines; vertex colours survive as
  `COLOR_0`) and **Download STL** (binary, geometry only, every vertex baked into world space, for
  slicers) beside Download USDZ, all built in the browser from the applied script and disabled
  while the editor holds unapplied edits
  ([receptron/mulmoclaude#3171](https://github.com/receptron/mulmoclaude/pull/3171)). The
  **Copy** button moves from the header to the right end of the "Edit ShapeScript Source" bar,
  next to the text it copies. Host code is unchanged; the bump and the refreshed lockfile are
  what deliver it.

### `manageShapeScript` replaces `publishShapeScript` — one gallery tool with `publish`, `update`, `delete`, `get`, `getList` — `@mulmoclaude/shapescript-plugin@5.0.0`

- **[#2073](https://github.com/receptron/mulmoterminal/pull/2073)** — the gallery is one tool with
  an `action`, the shape `manageCollection` has, and `publishShapeScript` is gone
  ([receptron/mulmoclaude#3161](https://github.com/receptron/mulmoclaude/pull/3161)). `publish`
  and `update` are what it did; `delete` removes the user's own post and every object under it;
  `get` answers a post's readable fields plus its ShapeScript source — anyone's published one,
  the user's own draft — and with `save: true` writes it under `artifacts/shapes/` where
  `presentShapeScript` opens it; `getList` is the gallery's own "My models" query, drafts
  included, newest first. The host's writer gains the three members the plugin now requires:
  `deletePost`, a transaction like `updatePost`'s that refuses a post replaced meanwhile and
  answers the document as deleted, whose objects are then removed; `listPosts`, the
  `uid == me` query ordered by `createdAt`; and `readScript`, a Storage `getBytes` from under
  the post's owner. `readPost` answers `null` for a document the rules hide (another account's
  draft). The tool keeps the `external` group and the never-auto-approved list: it publishes
  and deletes under the user's account, and a tool is grouped as a whole.

## mulmoterminal@4.23.0 — 2026-09-14

> **Setup guide:** [4.23.0 — A cursor cell catches up with the rest of the grid](https://receptron.github.io/mulmoterminal/guide/en/v4.23.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.23.0.html))

Cursor arrived in 4.22.0 able to run and to report its status, and with three things every other
cell had and it did not. This release closes all three. Nothing here needs configuring except the
GUI tools, and that is a switch the launcher already had.

### A cursor cell gets the GUI tools

- **[#2070](https://github.com/receptron/mulmoterminal/pull/2070)** — the **Canvas / Workspace data /
  External accounts** switches now reach cursor: the groups a directory registers are written into
  its `.cursor/mcp.json`, the way antigravity's are written into `.agents/mcp_config.json`. Your own
  entries in that file are untouched, and it is kept out of `git status` only when MulmoTerminal
  created it — grok's rule, because a project config a team committed on purpose must not be hidden
  from them. Two things about cursor were measured rather than assumed, and both fail SILENTLY when
  wrong: **an unapproved MCP server is simply absent** from the session (no prompt, no error — the
  agent reports having no servers), so each entry MulmoTerminal wrote is approved through
  `cursor-agent mcp enable` as the cell starts; and **cursor starts an MCP server on a curated
  environment**, so the group and the port travel as argv and the session is resolved through
  `/api/mcp-resolve` — the first end-to-end run wrote the file, recorded the approval, and still saw
  no server. Closes [#2066](https://github.com/receptron/mulmoterminal/issues/2066).

### A cursor cell gets its token badge

- **[#2071](https://github.com/receptron/mulmoterminal/pull/2071)** — the `⇡ input ⇣ output` badge
  every other cell wears. Cursor states its counts on the hook that ends a turn and in **no file at
  all**, so unlike every other agent's badge this one is folded in memory: restart the server and
  the count starts again at the next turn, which is absent rather than wrong. Two fields in the
  payload are traps — `model` is `"default"` on an Auto session, which is not a model id (so there
  is no `ctx %` until you pin one with `CURSOR_MODEL`), and `input_tokens` is the turn's whole input
  rather than a delta, so `cache_read_tokens` is deliberately not added to it. Copilot's badge
  branch was made explicit while there: every agent added since that function was written fell
  through to antigravity's reader, so a copilot id was being looked up under agy's HOME.

### A cursor cell says what it answered

- **[#2072](https://github.com/receptron/mulmoterminal/pull/2072)** — a finished cursor turn now
  carries its reply, so the completion notification quotes it, a **handoff** passes it to another
  cell, and a **round table** seat contributes it. All three were empty for cursor before. The one
  decision is which text is the answer: cursor marks a turn's end with a `turn_ended` record but
  flags no record as the last one, so the reply is the last assistant record before it that carries
  **no tool call** — a record mixing prose with a `tool_use` is a preamble by construction, and
  handing a round table a preamble as a seat's whole contribution is a bug this project has had once
  already. A prompt containing the literal text `</user_query>` also survives now: cursor does not
  escape the marker it wraps a prompt in (measured), and the conversation list's titles shared the
  same defect.

### The guide's GUI-tool pages are re-taught

- **[#2069](https://github.com/receptron/mulmoterminal/pull/2069)** — `basics`, `config`, `glossary`
  and the FAQ taught the GUI-tool split as a **two-way** choice, "Claude / Codex" against
  "Antigravity / Grok". It had been wrong since muse landed in 4.7.0 and wrong twice over after
  4.22.0. There are four routes — a per-spawn flag (claude, codex, copilot), a file in the working
  directory (antigravity, grok, cursor), a per-machine plugin narrowed per session (muse), and, until
  this release, nothing at all — and the guide says so in both languages. Two smaller claims were
  wrong for the same reason: `userMcpServers` also reach a full-GUI **copilot** session, and the ids
  a `customAgents` entry may not use are all eight built-in agents. Closes
  [#2068](https://github.com/receptron/mulmoterminal/issues/2068).

## mulmoterminal@4.22.0 — 2026-09-14

> **Setup guide:** [4.22.0 — Two more agents, and which of them will tell you it has finished](https://receptron.github.io/mulmoterminal/guide/en/v4.22.0.html) ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.22.0.html))

### Two more agent CLIs are first-class: GitHub Copilot CLI and Cursor CLI

- **[#2063](https://github.com/receptron/mulmoterminal/pull/2063)** — **GitHub Copilot CLI** runs in
  a cell: Agent Picker entry, its own WebSocket (`/ws/copilot`), and the whole GUI MCP on a
  per-spawn flag. One flag does what the other agents split in two — `--session-id <uuid>` sets the
  id for a NEW session *and* resumes that same session — so MulmoTerminal mints the id and there is
  no watcher, no attribution guess and no mapping log. Its status dots and tool history come from
  copilot's own hooks, registered **once per machine** in `<COPILOT_HOME>/hooks/mulmoterminal.json`
  because copilot has no `--settings` equivalent and its documented per-directory hook files do not
  load. Measured against copilot 1.0.83, and three of that vendor's documented behaviours failed on
  contact — `-p` runs the prompt and exits (a cell needs `-i`), `--resume=<id>` is the interactive
  picker rather than the resume flag, and `type: "http"` hooks never fire while the identical
  `type: "command"` list fires every time.
- **[#2065](https://github.com/receptron/mulmoterminal/pull/2065)** — **Cursor CLI** runs in a cell
  the same way (`/ws/cursor`, `--resume <uuid>` minting and resuming under an id this server
  invents; `cursor-agent create-chat` exists and is not needed). **Cursor is the only agent besides
  Claude that drives BOTH status halves** — `beforeSubmitPrompt` starts the turn and `stop` ends it
  — so a cursor cell you are not looking at raises the attention mark and plays the sound. `--trust`
  is passed as well as `--force`, because a directory Cursor has not seen otherwise blocks on a
  Workspace Trust prompt nobody is watching. Its chats live under
  `~/.cursor/projects/<slug>/agent-transcripts/`, where the slug is a truncated-and-hashed form of
  the path that cannot be reconstructed — so the conversation list reads each project directory's
  own `.workspace-trusted` to learn which directory it stands for, and omits any that does not say.
  Three things about cursor's hooks were measured and all three fail SILENTLY when wrong: **one
  unknown event name voids the whole hooks file**, **a hook command whose command line contains a
  URL is refused** and voids it the same way (hence a generated poster with the URL baked in), and
  **the interactive TUI and `-p` print mode fire different events** — the upstream report that the
  CLI omits `beforeSubmitPrompt`, `afterAgentResponse` and `stop` describes print mode, and all
  three fire in the TUI a cell runs.
- **Neither reports being blocked on input.** Every event that fires before an approval prompt also
  fires when nothing is asked, so mapping one would flag every tool call as needing you. Claude
  remains the only agent that can raise the amber "needs you" state; for the other six an approval
  prompt waits silently in the cell.
- **Cursor gets no GUI tools yet** ([#2066](https://github.com/receptron/mulmoterminal/issues/2066)):
  it reads `.cursor/mcp.json` and nothing here writes that file, so the launcher says so instead of
  offering four switches that cannot reach it.

### "Can we support `<some other CLI>`?" now has an inventory instead of an argument

- **[#2056](https://github.com/receptron/mulmoterminal/pull/2056)**,
  **[#2061](https://github.com/receptron/mulmoterminal/pull/2061)** —
  [`docs/agent-capability-matrix.md`](https://github.com/receptron/mulmoterminal/blob/main/docs/agent-capability-matrix.md)
  records what each capability requires of a candidate binary, how every hosted agent answers it,
  the probe list to run against a new one, and the file set an addition touches. Launching a CLI in
  a PTY is the cheap part; the notification, the resume, the GUI panel and the token badge are
  separate capabilities with their own preconditions, and the matrix is what a request like
  [#2055](https://github.com/receptron/mulmoterminal/issues/2055) is answered from. Both agents
  above were added by running its probe list rather than by reading vendor documentation, and in
  both cases the documentation did not survive contact.

### `publishShapeScript` updates a published model by `id` — `@mulmoclaude/shapescript-plugin@4.0.0`

- **[#2067](https://github.com/receptron/mulmoterminal/pull/2067)** — a new optional `id`
  argument — the tail of a post's gallery URL — rewrites the user's own post in place under the
  same URL instead of publishing a second copy
  ([receptron/mulmoclaude#3158](https://github.com/receptron/mulmoclaude/pull/3158)). Only the
  account that published it can update it; every other argument is optional then, a field
  given replacing the post's and one omitted keeping it. The host's writer gains the two
  members the plugin now requires: `readPost`, a `getDoc` of `shapes/{id}`, and `updatePost`,
  a `runTransaction` that re-reads the post, refuses it unless it still carries the owner and
  object ids the plugin read (`POST_CHANGED_MESSAGE`), and applies a field-level patch with a
  server `updatedAt` and no `createdAt`, which the rules freeze. Two edits racing on one post
  can no longer orphan each other's objects.

### `publishShapeScript` records which AI model wrote the script — `@mulmoclaude/shapescript-plugin@3.1.0`

- **[#2060](https://github.com/receptron/mulmoterminal/pull/2060)** — an optional `aiModel`
  argument — the model id the agent is running as, e.g. `claude-opus-5` — lands on the post, and the gallery's model page shows it as "Made with …". Host code is
  unchanged: the argument, the document and the prompt asking the agent to pass it are the
  plugin's.

### `publishShapeScript` uploads the script as a Storage object — `@mulmoclaude/shapescript-plugin@3.0.0`

- **[#2058](https://github.com/receptron/mulmoterminal/pull/2058)** — the gallery moved a post's
  ShapeScript source out of its Firestore document into a Storage object beside the thumbnail ([receptron/mulmoserver#266](https://github.com/receptron/mulmoserver/pull/266)):
  the document carries `scriptId`, never the text, and the rules there refuse a `script` field.
  The host's writer gains `uploadScript`, and every object it uploads — picture or script — is
  stamped `Cache-Control: public, max-age=31536000, immutable`, as the gallery's own editor does.
  The script cap moves from 900,000 bytes to the Storage rule's 10 MiB. A host on the previous
  plugin cannot publish once the gallery's new rules are deployed: the write is refused, not lost.

### A Copy button on a ShapeScript result — `@mulmoclaude/shapescript-plugin@2.8.0`

- **[#2057](https://github.com/receptron/mulmoterminal/pull/2057)** — the `presentShapeScript` view
  gains a **Copy** button that puts the ShapeScript source on the clipboard
  ([receptron/mulmoclaude#3131](https://github.com/receptron/mulmoclaude/pull/3131)), and the publish
  cap moves to 900,000 bytes. Host code is unchanged; the bump and the refreshed lockfile are what
  deliver it.

### `publishShapeScript` posts a model to the gallery — `@mulmoclaude/shapescript-plugin@2.7.0`

- **[#2054](https://github.com/receptron/mulmoterminal/pull/2054)** — a new host tool,
  `publishShapeScript`, posts a ShapeScript model to the public gallery on mulmoserver
  (server.mulmocast.com/shapes) under the signed-in user's Google account and answers the model's
  URL ([receptron/mulmoclaude#3123](https://github.com/receptron/mulmoclaude/pull/3123)). It takes
  the same source as `presentShapeScript` (`script` or `path`), a title, an optional description,
  keywords and the prompt the model was made from, and `published: false` for a draft. The post is
  a Firestore write over the remote-host session — the host already signs into mulmoserver's
  Firebase as the user for the phone remote — so there is no new endpoint or credential; with
  Remote Host disconnected the tool says how to connect it. A thumbnail is rendered with the same
  headless Chromium `renderShapeScript` uses and attached when the host has one. The document a
  post is, its key set and the keyword rule are the plugin's, matching mulmoserver's rules.

### The object budget counts objects, and a custom shape can recurse — `@mulmoclaude/shapescript-plugin@2.6.0`

- **[#2053](https://github.com/receptron/mulmoterminal/pull/2053)** — `presentShapeScript`,
  `renderShapeScript` and `exportShapeScriptUsdz` take plugin 2.6.0
  ([receptron/mulmoclaude#3112](https://github.com/receptron/mulmoclaude/pull/3112)). Building a
  tree failed with "ShapeScript produced more than 100000 objects" at about 10k cylinders: the
  100k ceiling was charged on every statement the converter visited — a `rotate`, a `color`, an
  `if`, a `group` — not on objects. Only nodes that put an object in the scene are charged now,
  each once, so the object and vertex ceilings agree. A recursive custom shape written the natural
  way (`branch { depth depth - 1 }`) overflowed the stack because its option expressions were
  evaluated in the body's scope where `depth` named the default; they are evaluated in the
  caller's scope now, and a shape with no way out stops at 256 levels with a script error. No host
  code changes.

### `loft` takes path sections only, lofts open paths — `@mulmoclaude/shapescript-plugin@2.5.1`

- **[#2051](https://github.com/receptron/mulmoterminal/pull/2051)** — `presentShapeScript`,
  `renderShapeScript` and `exportShapeScriptUsdz` take plugin 2.5.1
  ([receptron/mulmoclaude#3094](https://github.com/receptron/mulmoclaude/pull/3094)).
  **Behaviour change** toward upstream: a `fill { path … }` as a `loft` section is now refused
  with a message naming the fix, as the upstream app refuses it ("A mesh value was not expected
  in this context") — it rendered here before, so a model could preview fine and then fail in
  the app. Pass the path itself; `fill` on its own and inside `hull` stay legal. In the other
  direction, a section whose last point does not repeat its first is now lofted, closed
  implicitly as upstream does, where it used to fail with a misleading "requires at least two
  cross-sections". A `define`d or returned path stays a path. No host code changes.

### Dependencies

- **[#2052](https://github.com/receptron/mulmoterminal/pull/2052)** — `@google/genai` 2.22.0,
  `@mulmoclaude/core` 4.9.0, `material-symbols` 0.47.2. No user-facing change.

## mulmoterminal@4.21.0 — 2026-09-12

> **Setup guide:** [4.21.0 — Your OS opens the files this app cannot, and a spreadsheet no longer breaks when you click it](https://receptron.github.io/mulmoterminal/guide/en/v4.21.0.html)

### `text`, one statement per line, USDZ colours — `@mulmoclaude/shapescript-plugin@2.5.0`

- **[#2043](https://github.com/receptron/mulmoterminal/pull/2043)** — `presentShapeScript`,
  `renderShapeScript` and `exportShapeScriptUsdz` take plugin 2.5.0 (2.3.0 to 2.5.0 in one step).
  `text "Hello"` draws glyph outlines laid out as the upstream app does — left margin at x = 0,
  first baseline at y = 0, one unit per line, `size`, `wrapwidth`, `linespacing`, interpolation —
  which `fill` and `extrude` turn into letters with their counters, and a text is a value with
  `.bounds`. **Behaviour change** toward upstream: two statements on one line
  (`sphere { position 0 1 0 size 2 }`) are now a parse error naming the rule, as the upstream app
  reads a property's arguments to the end of the line; a saved script in that style fails until
  reformatted. `tau` is gone (write `2 * pi`). A USDZ export of coloured polygon meshes no longer
  comes out white or misplaced. No host code changes.

### Every upstream ShapeScript example renders — `@mulmoclaude/shapescript-plugin@2.3.0`

- **[#2041](https://github.com/receptron/mulmoterminal/pull/2041)** — `presentShapeScript`,
  `renderShapeScript` and `exportShapeScriptUsdz` take plugin 2.3.0 (2.1.0 to 2.3.0 in one step),
  so a script written against the upstream docs no longer hits a refused feature: materials
  (hex and named colours, `opacity`, `metallicity` / `roughness` / `glow`, `material { … }`),
  `print` output in the tool result, ranges and custom functions, shapes as values with
  `.polygons` / `.bounds` / `.volume`, `mesh { polygon { … } }`, `minkowski` and `inset` for
  rounded edges, and `extrude … along` for sweeps. All nine of the upstream project's example
  scripts render. Toward upstream: `for` / `if` / `switch` no longer reset transforms at their
  closing brace, a bare `path` draws as a line, `extrude` is centred on its profile plane and
  does not close an open path for you (an open path extrudes to a wall), and a lone `position`
  value is X alone. No host code changes.

### Opening a binary file in the Files pane was destroying it

- **[#2045](https://github.com/receptron/mulmoterminal/pull/2045)** — clicking a `.xlsx`, a `.png`
  or any other non-text file in the Files pane loaded it into the text editor as UTF-8. Every byte
  that is not valid UTF-8 became U+FFFD on the way in, so the editor already held a broken copy
  before anything was typed — and saving wrote that copy over the original. **The damage happened
  on READ**, which is why a "don't save binaries" guard would not have helped. The rule is now a
  pure function, `losslessText()`: a file is editable when its bytes survive a UTF-8 round trip,
  and nothing else. The read route answers `415` with `kind: "binary"` **before** it takes a
  backup, and the write route refuses a file on disk that is not lossless text — checked before
  `backupCurrentFile`, which itself reads as UTF-8. The pane shows what the file is and offers to
  open it in the OS instead.

### The file tree can hand a file to your OS

- **[#2044](https://github.com/receptron/mulmoterminal/pull/2044)** — right-click a row in the
  Files pane and pick **Show in folder** (a directory row says **Open this folder**) to reveal it
  in Finder, Explorer or your Linux file manager, selected rather than merely opened. The argv is a
  pure function, `revealArgv()`: `open -R` on macOS, `explorer /select,` on Windows, and the
  parent directory for the `xdg-open` family, which has no reveal verb. Closes
  [#2039](https://github.com/receptron/mulmoterminal/issues/2039).
- **[#2046](https://github.com/receptron/mulmoterminal/pull/2046)** — a file the browser cannot
  display now opens in the OS's default application instead of being downloaded. Which files those
  are is decided by one shared rule (`common/rawContentType.ts`, extracted with a differential
  harness over 20,608 generated inputs, 0 mismatches), so a terminal link, the Files pane and the
  raw route cannot disagree about one file. A `POST /api/files/open` route does the opening and
  refuses a directory. Closes
  [#2038](https://github.com/receptron/mulmoterminal/issues/2038).

### A file you save from the app keeps its own name

- **[#2042](https://github.com/receptron/mulmoterminal/pull/2042)** — the raw file route sent no
  `Content-Disposition`, so a browser named the download after the last path segment it saw: every
  save came out as `raw.pdf`, `raw.png`, `raw.csv`. The route now advertises the real file name,
  `inline` so a PDF still previews in a tab. The name is picked by a pure function,
  `servedFileName()`, which compares path segments **exactly** — a trailing space in a file name is
  part of the name, the third time that rule has bitten this repository. Closes
  [#2040](https://github.com/receptron/mulmoterminal/issues/2040).

### GitHub Actions from the cell header

- **[#2048](https://github.com/receptron/mulmoterminal/pull/2048)** — the path menu's GitHub
  section gained **Actions**, next to Repository, Issues and Pull requests, in GitHub's own tab
  order. The seventh row also made the menu taller than the cell could clip, measured in a real
  Chromium against the built stylesheet: a cell 217–243px high hid the bottom row, which a 3x3 grid
  in an 800px window lands on. The menu is now placed against **the cell's box intersected with the
  window** and scrolls past that. Closes
  [#2047](https://github.com/receptron/mulmoterminal/issues/2047).

### Fixes

- **[#2050](https://github.com/receptron/mulmoterminal/pull/2050)** — a deck picked from the
  `[Mulmo]` menu on an already-enlarged cell without the render MCP was hidden behind "Canvas is not
  enabled for this session", and collapsing and re-enlarging the cell was the only way to see it.
  `canvasHasCard` is a cache taken when the enlargement changes, and only the Files-pane route
  refreshed it by hand; `openCanvasFor` now asks the store itself, but only when the pane would
  otherwise carry that message. Closes
  [#1965](https://github.com/receptron/mulmoterminal/issues/1965).
- **[#2049](https://github.com/receptron/mulmoterminal/pull/2049)** — dependency update. It carries
  `@mulmoclaude/mulmoscript-plugin` 4.6.0 → 4.8.0: **a failed deck save now appears as a red banner
  under the tab row** instead of only in the console (the editor keeps showing your edit either
  way, so a silent refusal used to look exactly like a success), three save-lifecycle races are
  fixed, and the Canvas View sends the stories root its card names — so a card carrying a root id
  written by an earlier version saves to that root instead of the default one. Also vite 8.3, zod
  4.6.2 and `@codemirror/state` 6.7.4.

## mulmoterminal@4.20.0 — 2026-09-11

> **Setup guide:** [4.20.0 — Your ShapeScript models need converting, and a deck in your repo finally saves](https://receptron.github.io/mulmoterminal/guide/en/v4.20.0.html)

### ShapeScript follows the upstream language now — `@mulmoclaude/shapescript-plugin@2.0.0`

- **[#2033](https://github.com/receptron/mulmoterminal/pull/2033)** — `presentShapeScript`,
  `renderShapeScript` and `exportShapeScriptUsdz` now read a script the way
  the upstream [ShapeScript](https://shapescript.info/mac/) app does: `size` is the **diameter** of
  a sphere, cylinder, cone, circle or polygon; `orientation` (alias `rotation`) and `rotate` take
  **half-turns** as `roll yaw pitch` (0.5 = 90°); path `point` / `curve` coordinates are
  **absolute** in the path's frame, with `curve` a Bézier control point; a `path` may carry its own
  `position` / `orientation` / `size`; `seed N` reseeds `rnd` for its block; and function arguments
  may be space-separated (`max(0 (j - 1))`) as upstream writes them, with `.first` … `.last` ordinal
  members. A script written against the upstream docs renders the same here, and a script written
  here opens in the upstream app.
- **Breaking for `.shape` files saved under the old conventions** (radius sizes, radian rotations,
  relative path points). They still parse but render at half size or rotated wrong — convert them:
  the `size` of every `sphere`, `cylinder`, `cone`, `circle`, `polygon` and `torus` ×2 (the first
  component for a cylinder or cone, all of them for a sphere); a `rotation X Y Z` property in
  radians → `orientation roll yaw pitch` in half-turns, each axis negated and divided by pi (the old
  X value becomes the new third component, the old Z the first); a `rotate` command in full turns →
  half-turns, negated and doubled; path `point` / `curve` deltas → absolute points, and the old
  four-argument `curve x y cx cy` → a `curve cx cy` control point between two `point`s; `tau` → `2 * pi`
  if the file must also open in the upstream app. MulmoClaude shares these files, so both hosts
  moved to 2.0.0 together (mulmoclaude#3069).

### Take a 3D model out of the chat as a USDZ file

- **[#2031](https://github.com/receptron/mulmoterminal/pull/2031)** — a ShapeScript model can
  now leave MulmoTerminal as a **USDZ** file — Apple's AR format: AR
  Quick Look places it in the room on iPhone and iPad, and Quick Look previews it on a Mac. New host tool **`exportShapeScriptUsdz`** takes
  the same source as `presentShapeScript` (inline, or a `.shape` you point it at), writes the
  file beside the model under the workspace `artifacts/shapes/`, and answers with the absolute
  path. It sits in the **Canvas (render MCPs)** group with the other two ShapeScript tools and
  runs without asking: it serialises geometry to one local file and reaches nothing outside the
  workspace. The `presentShapeScript` view also gains a **Download USDZ** button that builds the
  same file in the browser. Both come from `@mulmoclaude/shapescript-plugin@1.4.0`; the tool's
  contract, the exporter, and the file's location are the package's, shared with MulmoClaude.

### A deck kept in a repository opened, then failed at everything after

- **[#2036](https://github.com/receptron/mulmoterminal/pull/2036)** — a MulmoScript deck stored
  anywhere but the workspace's own `artifacts/stories/` **opened in the Canvas and then answered
  `File not found` to every beat image and every save**. The card travelled as `stories/<tail>`
  plus the root's id, and the reopen carries a root — so opening worked. But the View's own
  dispatches (`updateScript`, `updateBeat`, `beatImage`, the movie and PDF polls) pass `filePath`
  through and send **no root**, so each one resolved the tail against the DEFAULT stories root.
  A deck in a repository showed a red error on every beat and failed to save in silence. Those
  decks now travel as their **own absolute path** — the `byPath` form the plugin has taken since
  4.6.0 — which cannot lose a root because it has none. Measured against a running server before
  and after. The spelling is the root's **canonical** one (the server's realpathed path), so a
  workspace reached through a symlink does not give one deck two Canvas cards; a deck under no
  registered root is unchanged. Closes [#1970](https://github.com/receptron/mulmoterminal/issues/1970).

### The conversation menu ran off the screen with nothing to scroll

- **[#2032](https://github.com/receptron/mulmoterminal/pull/2032)** — on a grid of about twenty
  cells, a cell's conversation menu was **1750px tall in an 800px viewport** with **no scrollable
  element anywhere**, so the ROUND TABLE settings and its Start button could not be reached at all.
  The reporter was zooming the browser to 50% to work around it. The menu now measures the space
  it has, opens **upward** when that is roomier, and caps its height; the long lists scroll on
  their own while Start, room, turns, stop and watch stay outside the scrollers. At an extremely
  short viewport the menu itself scrolls, so those controls stay **reachable** rather than clipped.
  Closes [#2003](https://github.com/receptron/mulmoterminal/issues/2003).

### Two buttons in one cell header wore the same icon

- **[#2035](https://github.com/receptron/mulmoterminal/pull/2035)** — the same speech-bubble
  (`forum`) meant four different things, and **two of them sat in the same cell header**, so there
  was no telling them apart before pressing one. The prompts button — a list of what *you* sent,
  nothing to do with a conversation — is now an **`outbox`** tray, and the "talk to another
  terminal" button's tooltip says what it actually offers (bring in the last turn, exchange a turn,
  start a round table) instead of naming itself.
  Closes [#2004](https://github.com/receptron/mulmoterminal/issues/2004).

### The Update badge was painted by the browser, not by the theme

- **[#2037](https://github.com/receptron/mulmoterminal/pull/2037)** — `tailwind.css` ships without
  preflight on purpose, and nothing else reset a button's background, so **any `<button>` that
  named no background was painted with the BROWSER's button face** — a light grey no theme chose.
  Under accent ink that measured **1.74:1 in nord** and 2.82:1 in midnight: the Update pill was
  unreadable until you hovered it. Fixed as a rule rather than at one button (the same thing was
  happening to the Copy button inside that pill's own dropdown): one `button { background-color:
  transparent }` in `@layer base`, where every `bg-*` utility still outranks it. Measured across
  four themes and two screens before and after — **eight buttons changed, all eight of them the
  ones the browser was painting, and 312 others did not move**. nord is now 5.03:1, midnight
  4.91:1, daylight 5.17:1. Closes [#1961](https://github.com/receptron/mulmoterminal/issues/1961).

### A comment that described the opposite of what the code does

- **[#2034](https://github.com/receptron/mulmoterminal/pull/2034)** — the handoff menu's
  `slotLabel` carried a comment saying the uid in `cell-<uid>` is "what the user sees on the cell".
  It is an **array position**, renumbered on every grid parse and shown on no cell — the file that
  assigns it says so. Acting on the false premise was why `#3 · claude · ~/mulmoclaude` was thought
  to be enough of a label, when two terminals in one directory produce rows differing by that
  number alone. The comment now says what is true; the labelling itself is left to
  [#2005](https://github.com/receptron/mulmoterminal/issues/2005).

## mulmoterminal@4.19.0 — 2026-09-10

> **Setup guide:** [4.19.0 — Read a collection and drive its chat without leaving it](https://receptron.github.io/mulmoterminal/guide/en/v4.19.0.html)

### A chat started from a collection no longer closes the collection

- **[#2016](https://github.com/receptron/mulmoterminal/pull/2016)** — starting a chat from a
  collection card or template moved the session into a grid cell and navigated to `/terminals`,
  which **closed the collection you were reading**. The chat is still an ordinary grid cell; while
  the collection is open, that **same terminal** is now driven from a pane under it. It is a
  **teleport, not a handover** — the same mechanism that moves an enlarged cell into `.zoom-main`
  — so the component is never remounted and the socket, the xterm and the scrollback stay single.
  Several chats live in **tabs** carrying the roster's own attention colours and summaries, the
  Collections button shows how many are open, and a session the server reaps folds its tab away.
  The pane **docks below or beside** the collection, each with its own remembered size, resizable
  by drag or keyboard. The pairing survives a reload. **"Move to the grid" is gone** — there is
  nothing to move any more. Closes [#2001](https://github.com/receptron/mulmoterminal/issues/2001).
- **[#2022](https://github.com/receptron/mulmoterminal/pull/2022)** — a screenshot of the
  side-docked pane in both guides.

### A cell opened from a collection now says which collection

- **[#2027](https://github.com/receptron/mulmoterminal/pull/2027)** — a chat opened from a
  collection runs in the workspace, so every one of them drew the same project favicon and a grid
  holding several was unreadable: nothing said which cell was opened for which collection. The
  cell header now carries **the collection's own icon**, right after the status dot, in the tiled
  and enlarged views and in the cockpit roster and filmstrip. It is resolved **once at spawn** on
  the server and filed beside the session (`~/.mulmoterminal/session-collections.jsonl`), not held
  in the browser — so it survives a reload, another tab and another device, which the localStorage
  approach could not. The project favicon stays: "which cwd" and "which collection" are different
  questions. Closes [#2020](https://github.com/receptron/mulmoterminal/issues/2020).

### Repairing a stuck cell was making it permanently dead

- **[#2026](https://github.com/receptron/mulmoterminal/pull/2026)** — the
  `Cannot read properties of undefined (reading 'onShowLinkUnderline')` in the console was **not
  noise**. `@xterm/addon-canvas` asks the core to rebuild the DOM renderer as it disposes, and
  xterm 6 hands that renderer a `linkifier` the terminal's own dispose has already released — so
  the rebuild throws. `rebuildTerminal`, which is the repair for a frozen cell, did not catch it,
  so `connect()` never ran and the fresh terminal was left **with no socket**: the button for
  "fix this stuck cell" was the thing that killed it. Renderer lifecycle now lives in one place
  (`terminalRenderer.ts`), the renderer is disposed **before** the terminal, and neither throw
  reaches the caller. Closes [#2021](https://github.com/receptron/mulmoterminal/issues/2021).

### Running in your own project directory no longer litters it

- **[#2025](https://github.com/receptron/mulmoterminal/pull/2025)** — `npx mulmoterminal` defaults
  the workspace to the directory you ran it from, so the scheduler's execution state and logs
  (`config/scheduler/state.json`, `data/scheduler/logs/`) and the notifier's (`data/notifier/`)
  were written **into one of your own projects** — and deleting them was pointless, because the
  next hourly run wrote them again. They now live under
  `~/.mulmoterminal/workspaces/<workspace-key>/`, one directory per workspace, keyed on the
  canonical path so a symlinked workspace and the real one share a single history. The **managed**
  workspace (`MULMOCLAUDE_WORKSPACE_PATH`, `~/mulmoclaude` by default) is unchanged — MulmoClaude
  reads the same files there, and splitting them would give the two apps different answers. This
  repo already made that promise for seeded presets; the scheduler and the notifier had never been
  held to it. What you made stays in the workspace either way: collections, feeds, and the tasks
  you write in `config/scheduler/tasks.json`.
  Closes [#2024](https://github.com/receptron/mulmoterminal/issues/2024).
- **[#2029](https://github.com/receptron/mulmoterminal/pull/2029)** — two of the nine
  `initUserTaskScheduler` calls in the scheduler spec were still letting the state root default,
  so running the suite left directories in the home of whoever ran it. Found by measuring the real
  home rather than by a failing test — the spec is green either way.

### The built-in hourly tasks can be switched off

- **[#2028](https://github.com/receptron/mulmoterminal/pull/2028)** — the hourly collection/feed
  refresh and the hourly Google Calendar sync were registered unconditionally, with no config key
  and no environment variable, while a task you wrote in `config/scheduler/tasks.json` has always
  honoured `enabled: false`. Two new keys close that asymmetry:

  ```json
  { "feedRefreshEnabled": false, "calendarSyncEnabled": false }
  ```

  Both default **on**, and only an explicit `false` turns one off — an absent key, `null`, `0` and
  the string `"false"` all leave the task running, so no existing config changes behaviour on
  upgrade. It takes effect at the next server start, because the scheduler registers once at boot.
  There are checkboxes in **Settings → Sessions** as well. They do **not** touch your own tasks: an
  enabled one in `tasks.json` still registers and still drives the tick loop with all three
  built-ins off. Closes [#2015](https://github.com/receptron/mulmoterminal/issues/2015).

### Maintenance

- **[#2030](https://github.com/receptron/mulmoterminal/pull/2030)** — the Codex auto-review
  workflow no longer runs on every `pull_request`; it is `workflow_dispatch` only
  (`gh workflow run "Codex auto-review" -f pr_number=<N>`). `main` is not branch-protected and the
  check was never required, so nothing is blocked by it.
- **[#2023](https://github.com/receptron/mulmoterminal/pull/2023)** — dependency updates
  (Markdown parsing, schema validation, `@types/node`, code analysis, TypeScript linting).

## mulmoterminal@4.18.0 — 2026-09-09

> **Setup guide:** [4.18.0 — Let the agent look at what it built](https://receptron.github.io/mulmoterminal/guide/en/v4.18.0.html)

### The agent can look at the 3D model it just wrote

- **[#2010](https://github.com/receptron/mulmoterminal/pull/2010)** — an agent could write a
  ShapeScript model and show it to you, but it could not SEE it: it was working from the source
  text alone, so "the handle is inside the cup" was something only you found out. New
  **`renderShapeScript`** draws the model to a PNG — four camera angles on one labelled sheet by
  default, because one view cannot settle what is in front of what — and hands back the file for
  the agent to read before showing you anything. It takes the same source as
  `presentShapeScript`: inline, or a `.shape` you point it at. It lives in the same **Canvas
  (render MCPs)** group, so a cell that can show a model can check one, and it runs without asking
  like the other drawing tools — it writes a PNG into your workspace artifacts and reaches nothing
  outside this machine. Drawing needs a local headless browser; where there is none, the tool says
  so and the agent carries on with `presentShapeScript`.

### A 3D model is a file you can edit

- **[#2000](https://github.com/receptron/mulmoterminal/pull/2000)** — a ShapeScript model used to
  live only inside the chat message that produced it, so editing one meant editing a copy: the
  source box wrote back into the conversation, and nothing on disk knew about it.
  `@mulmoclaude/shapescript-plugin` 1.1.0 makes it a **file**. A new model is saved to
  `artifacts/shapes/`, `presentShapeScript` can be pointed at a `.shape` that already exists
  (yours, or one it wrote earlier) and presents it in place rather than copying it, and the
  source editor now saves back to that same file and re-reads it when opened — so a model the
  agent rewrote is what you see, not a stale copy. The plugin also raised its conversion budgets
  (100,000 objects, 5,000,000 vertices, a 30-second wall clock), which is what lets a genuinely
  large procedural model through: the old object cap refused a 150×150 grid of cubes while using
  barely a quarter of its vertex budget.
- **[#2006](https://github.com/receptron/mulmoterminal/pull/2006)** — and then a model with one
  brace too many took the whole server down. `presentShapeScript` on a script whose braces do not
  balance never returned: the plugin's top-level parse loop spun on the unmatched `}` forever, and
  because that parse is synchronous and runs inside this server, it did not fail one tool call — it
  pinned the process. Still listening on its port, 100% CPU, accepting nothing, every `/api/*`
  request and websocket timing out until it was restarted. An agent writing a 130-line model is
  exactly who trips this. Fixed upstream in
  [mulmoclaude#3058](https://github.com/receptron/mulmoclaude/pull/3058) and taken here as
  shapescript-plugin **1.1.1**: an unmatched brace is now a parse error naming its line and column,
  like every other diagnostic the tool returns.

### A conversation you cleared came back — and was re-sent on the next turn

- **[#2014](https://github.com/receptron/mulmoterminal/pull/2014)** — `/clear` makes claude take a
  new id for itself and freezes the transcript under the cell's own key, so that file holds the
  conversation you just ended. The reconnect only asked "does that file exist" and resumed it. On a
  host with no tmux — Windows — that happened at **every reboot**: the cell came back with the
  cleared conversation in it, and the first thing you typed re-sent the whole of it. The reporter
  measured **478,237 tokens** on one such turn, and found eleven days of the same frozen transcript
  appended into a single 9.7MB file, because each reboot resumed it again
  ([#2013](https://github.com/receptron/mulmoterminal/issues/2013), with the repro and the numbers).
  The resume decision now reads the cleared mark the app already keeps on disk, and starts a fresh
  session instead. A session tmux is still holding is untouched — that claude is the conversation
  you have *after* the clear.

### Smaller things that were wrong

- **[#2008](https://github.com/receptron/mulmoterminal/pull/2008)** — the park button (🌙) sat on
  launcher and command cells, where pressing it did nothing at all. It was meant to appear only on
  a session terminal, and the guard could never be true: Vue casts an absent boolean prop to
  `false`, so "opt out by not passing it" opted nothing out. Present since parking shipped
  ([#2007](https://github.com/receptron/mulmoterminal/issues/2007)).
- **[#2009](https://github.com/receptron/mulmoterminal/pull/2009)** — codex's resume list showed the
  wrong title for the session you were in, and `/rename` never reached it: codex moved a user turn
  from `event_msg/user_message` to `response_item/message`, and the reader was still looking for
  the old shape ([#1962](https://github.com/receptron/mulmoterminal/issues/1962)).
- **[#2012](https://github.com/receptron/mulmoterminal/pull/2012)** — the same record is read in two
  more places, the prompts pane and the handoff text, and #2009 had not covered them
  ([#2011](https://github.com/receptron/mulmoterminal/issues/2011)).

### Under the hood

- **[#2019](https://github.com/receptron/mulmoterminal/pull/2019)** — the Windows CI job had started
  failing about half the time. The rasterising tests are the only ones that launch a real Chromium
  — one per call, closed again after — which costs about a second on a developer machine and more
  than the suite's 15-second default on a Windows runner. They carry a budget that matches now, and
  one of them was folded into another so there is one launch fewer
  ([#2018](https://github.com/receptron/mulmoterminal/issues/2018)).

## mulmoterminal@4.17.0 — 2026-09-08

> **Setup guide:** [4.17.0 — Your favourites on the toolbar](https://receptron.github.io/mulmoterminal/guide/en/v4.17.0.html)

### A favourite is one press away

- **[#1991](https://github.com/receptron/mulmoterminal/pull/1991)** — pinning a collection put it in
  the row at the top of the Collections overlay, which is invisible until the overlay is open, so
  opening a pinned thing cost two presses every time. A few of those pins can now sit in the
  **toolbar itself**, beside Grid and Collections. New global key `toolbarPins`
  (`["collection:works", …]`, five buttons, empty by default) and a **Settings → Toolbar pins**
  checklist that offers exactly what is pinned. They sit on the view-switch side of the toolbar's
  rule on purpose: pressing one leaves the view you are in, which is what everything left of that
  rule does. Nothing renders while none is promoted — the empty case leaves the header, rule
  included, exactly as it was.
- **[#1998](https://github.com/receptron/mulmoterminal/pull/1998)** — the guide got screenshots of
  both surfaces, captured against a scratch server with invented pins so no real workspace appears
  in them.

### The shared favourites file stops losing fields

MulmoTerminal and MulmoClaude share `<workspace>/config/shortcuts.json`, and **both apps rebuild
every record they write** — so a field only one of them names is deleted by the other, silently, and
visibly only from the app that lost it.

- **[#1994](https://github.com/receptron/mulmoterminal/pull/1994)** — MulmoClaude stores an accent
  **colour** and draws it in its launcher; MulmoTerminal rebuilt each record from the four fields it
  knew, so **every pin or unpin here wiped the colours from every entry**. It reappeared on the next
  collection-index visit in MulmoClaude, which is why it read as flicker rather than as a bug.
- **[#1997](https://github.com/receptron/mulmoterminal/pull/1997)** — a pin created *here* arrived
  colourless: the plugin has been passing the colour to the pin toggle all along, and this app's
  props did not declare it.
- **[#1999](https://github.com/receptron/mulmoterminal/pull/1999)** — the general form. Fields this
  build does not know are now **carried through** rather than dropped, the way
  `serializableAppConfig` already treats unknown keys in the global config (#966): the file is the
  union of every version that shares it. Carried, not merged — a field the other app has just
  removed stays removed. The matching change on MulmoClaude's side is
  [mulmoclaude#3055](https://github.com/receptron/mulmoclaude/issues/3055); until it lands, the
  protection is one-directional.

### A deck outside a stories root opens in Canvas

- **[#1990](https://github.com/receptron/mulmoterminal/pull/1990)** — a Canvas card's identity was
  the **wire spelling** of its path, which is a function of what the server has registered rather
  than of the file. Adding a directory preset and restarting split one deck into two cards, and two
  decks under different workspaces could share one identity when neither had a path component. The
  identity is now the file.
- **[#1992](https://github.com/receptron/mulmoterminal/pull/1992)** — with that fixed, **Open in
  Canvas** no longer needs the deck to live under a registered stories root: a `.json` deck anywhere
  opens by its own absolute path. The button was withheld because the card would otherwise split in
  two, not because the path could not be opened.

### Also

- **[#1989](https://github.com/receptron/mulmoterminal/pull/1989)** — `docs/facts.json`, the
  machine-readable statement of what this package is, said `4.4.0` while 4.16.1 was on npm: twelve
  releases of a file answering wrong to readers who cannot tell. Its schema stated the rule in prose
  and nothing enforced it; a test now pins `version` and `requires.node` to `package.json`.

## mulmoterminal@4.16.1 — 2026-09-07

> **Setup guide:** [4.16.1 — Node 22.12, and four fixes](https://receptron.github.io/mulmoterminal/guide/en/v4.16.1.html)

### Node 22.12 is the floor, and now everything says so

- **[#1982](https://github.com/receptron/mulmoterminal/pull/1982)** — `@google/genai` 2.21.0,
  `material-symbols` 0.47.1 and `puppeteer` 25.10.0. puppeteer 25.10 declares `node >=22.12`, and it
  is a **runtime** dependency here (PDF export, the shared-app headless preview), so `engines.node`
  moved with it. `jsdom` 29 → 30 was left alone as a major needing its own evaluation.
- **[#1987](https://github.com/receptron/mulmoterminal/pull/1987)** — the requirement moved and
  nothing that tells a person moved with it. The README, both guides, `docs/facts.json` and the
  `init` doctor's own gate all still said 22.9, so `npx mulmoterminal init` printed a tick for a
  Node that npm would then refuse to install on. All of them now say 22.12. The interesting half is
  why it happened: `package.json` had no test asserting anything about `bin/`, and
  `cli-args.spec.ts` asserted the label against a constant it also owned — **both green while they
  disagreed**. The spec now reads `engines.node` from the manifest and pins the doctor's label to
  it, so the next engine bump goes red here instead of shipping.

### A deck can be opened by absolute path

- **[#1971](https://github.com/receptron/mulmoterminal/pull/1971)** — `presentMulmoScript` with a
  full path returned `Invalid filePath`, so a deck kept in a repository, or written by another
  tool, could only be opened by copying it into the workspace. `@mulmoclaude/mulmoscript-plugin`
  4.6.0 supports absolute paths but **only when the host opts in**, so bumping the dependency alone
  changes nothing; the wiring is the change. `server/backends/openPath.ts` gains
  `mulmoScriptByPath`, built from the same `createByPathFileOps` as the markdown and HTML ones — so
  the containment rules stay shared with `@mulmoclaude/core/files` and identical to MulmoClaude's.
  The tool call and the View dispatch now build their execute context from the same place, because
  passing `byPath` to only one of them would have made a file openable by an agent and not by the
  View. **Relative `filePath` is unchanged** and still resolves under `artifacts/stories`, pinned by
  a regression test that puts a same-named deck on both sides. The file tree's **Open in the Canvas**
  gate stays in-root deliberately: an absolute-path card would give one deck two card identities and
  split `canvasIdentity.ts`'s re-open aggregation.

### Fixes

- **[#1977](https://github.com/receptron/mulmoterminal/pull/1977)** — on a host with **no tmux**, a
  reattach replayed the buffered tail into the normal buffer, so a Claude cell came back with the
  same answer drawn several times over and interleaved ([#1972](https://github.com/receptron/mulmoterminal/issues/1972),
  [#1773](https://github.com/receptron/mulmoterminal/issues/1773)). The mode-restoration prefix was
  read out of tmux and `terminalModePrefix` was gated on `entry.tmux`, so with no tmux it went out
  empty. A new `TerminalModeTracker` scans the PTY byte stream for DECSET/DECRST and records which
  modes are on, carrying a partial escape sequence across chunk boundaries; `reattachPty` uses that
  as the fallback, so the browser enters the alternate screen before the replay arrives.
- **[#1978](https://github.com/receptron/mulmoterminal/pull/1978)** — the IME pre-edit box was a
  **black rectangle on light themes** ([#1973](https://github.com/receptron/mulmoterminal/issues/1973)):
  xterm.css paints `.xterm .composition-view` white-on-black and nothing overrode it. It now takes
  `--term-fg`, `--bg-selected` and `--accent` from the active palette — `--bg-selected` rather than
  `--term-selection` on purpose, so composing text stays distinguishable from a mouse selection.
- **[#1981](https://github.com/receptron/mulmoterminal/pull/1981)** — clicking a file link in
  terminal output while the Files pane was closed could open **the file the pane remembered**
  instead ([#1979](https://github.com/receptron/mulmoterminal/issues/1979)). `restore()` and the
  click were racing at startup; the restore now stands down when a file has already been requested,
  using the same `fileReqId` counter `loadFile()` already resolves races with. Tree expansion still
  runs unconditionally — only the file open is guarded.

### Docs

- **[#1975](https://github.com/receptron/mulmoterminal/pull/1975)** — the "Updates" line pointed
  only at the Japanese account [@SingularitySoci](https://x.com/SingularitySoci). It now names
  [@mulmocast](https://x.com/mulmocast) alongside it, so an English reader has a window that is
  theirs, across the README, `docs/index.md` and both guide indexes
  ([#1974](https://github.com/receptron/mulmoterminal/issues/1974)).

- **[#1980](https://github.com/receptron/mulmoterminal/pull/1980)** — routine dependency refresh
  (routing, security, build, lint and test packages).

## mulmoterminal@4.16.0 — 2026-09-03

> **Setup guide:** [4.16.0 — Decks in an ordinary repository](https://receptron.github.io/mulmoterminal/guide/en/v4.16.0.html)

### A deck in an ordinary repository can now be opened

4.15.0 shipped the deck menu and the file tree's **Open in the Canvas** — and both only worked
under the workspace MulmoTerminal was started in. A deck anywhere else was found and correctly
refused, because nothing outside that one registered root could be opened at all.

- **[#1958](https://github.com/receptron/mulmoterminal/pull/1958)** — every directory the launcher
  has saved is now a stories root, registered at startup alongside the workspace. No new
  configuration: a root is a directory you already launch in. Read **once at startup**, so a
  repository opened for the first time needs a restart before its decks can be shown — the
  deliberate half of the trade, because the plugin's ops are one instance per process and own the
  in-flight movie/PDF state that rebuilding them would discard.

### The Tools pane stops being a dead end

- **[#1967](https://github.com/receptron/mulmoterminal/pull/1967)** — "No GUI plugin tools enabled."
  said the one thing the reader could already see. It now says where tools come from and how to turn
  a group on, naming the launcher's own switches. It also stops **claiming** that: an empty list
  from a failed request, an unreadable response, or a request still in flight is no longer reported
  as a confirmed empty configuration, so the pane never sends anyone to reconfigure a folder that is
  fine.
- **[#1969](https://github.com/receptron/mulmoterminal/pull/1969)** — switching cells kept the
  previous session's tool list, and its "this agent reports no hooks" note, on screen until the new
  answer arrived. The list now carries the session it describes, so it cannot outlive it — while a
  same-session refresh still keeps the answer it has.
- **[#1960](https://github.com/receptron/mulmoterminal/pull/1960)** — the `mulmoterminal-shared-app`
  skill used to stop and point the user at the launcher's tool-group switch, which someone who has
  never seen it cannot find. It now hands the agent the `claude mcp add` command that switch runs,
  so the only thing left for the user is reopening the cell.

### Fixes

- **[#1955](https://github.com/receptron/mulmoterminal/pull/1955)** — a collection's custom view
  could 404 in the Canvas. Staged authoring keeps `views/*.html` in the staging directory alone, and
  the host's predicate for "is this a managed workspace" was asking whether the path was
  `~/mulmoclaude` — so this server's own workspace lost staging entirely.
- **[#1959](https://github.com/receptron/mulmoterminal/pull/1959)** — `@mulmoclaude/core` 4.6.0,
  which decides staged-ness per collection slug rather than per root. Without it a stale staged view
  could win over a committed one for a collection that was imported rather than staged.

## mulmoterminal@4.15.0 — 2026-09-03

> **Setup guide:** [4.15.0 — Show a deck from your repository](https://receptron.github.io/mulmoterminal/guide/en/v4.15.0.html)

### Open a mulmoScript deck in the Canvas — four PRs, one story

A presentation deck kept in a repository could only be opened by asking the agent to do it, one
turn at a time. It can now be opened directly, from three places, and the deck stays the file in
your repository — editing it in the Canvas edits that file.

- **[#1924](https://github.com/receptron/mulmoterminal/pull/1924) — right-click a row in the file
  tree.** The row menu gained **Open in the Canvas**, offered for the files a plugin can actually
  render. It works in any cell that has a Canvas beside it, including a plain shell cell.
- **[#1934](https://github.com/receptron/mulmoterminal/pull/1934) — decks anywhere under the
  workspace.** Until now the mulmoScript plugin served stories from `artifacts/stories` alone, so a
  deck kept beside the code it is about could not be opened at all. The workspace subtree is now
  registered as a named stories root, which is what lets a deck live in the repository. Two decks
  of the same name in different roots stay two separate Canvas cards.
- **[#1942](https://github.com/receptron/mulmoterminal/pull/1942) — a refusal now says why.** A
  click the server refused looked exactly like a dead button. The reason it gives — the deck was
  deleted, the workspace moved since startup — is now shown in the Files pane, announced through a
  live region so a screen reader gets it too.
- **[#1950](https://github.com/receptron/mulmoterminal/pull/1950) — the `Mulmo` header menu.** A
  dropdown beside **Run** and **Skill**, listing this project's decks. Picking one shows it in the
  Canvas without a turn spent asking the agent, which means it costs no tokens and works while the
  agent is busy. Two sources and **no search of your disk**: the workspace's own `artifacts/stories`,
  plus the paths you list in a new per-project `decks` key. A search was built first and deleted —
  in a real workspace it found 250 decks, of which 217 were a checked-out repository's test
  fixtures.

### Collections: see and change which agent a chat starts

- **[#1940](https://github.com/receptron/mulmoterminal/pull/1940)** — the agent a collection's chat
  launches (`launchAgent`) is global and persistent, but could only be seen in one dropdown in the
  Collections overlay. Set it to something other than Claude once and every chat started from a
  screen without that dropdown used it — which produced a real "why is Meta Muse starting?" report
  that was configuration, not a bug. A shared picker now appears in the in-cell Collections pane
  header and in Settings' skill-launch dialog, and stays out of the way while the value is `claude`.
- **[#1946](https://github.com/receptron/mulmoterminal/pull/1946)** — the chat modal covers the
  screen and blurs what is behind it, so the picker was invisible at the one moment it is needed.
  It now fills the footer slot the plugin opened for it (`@mulmoclaude/collection-plugin` 4.6.0).

### Fixes

- **[#1952](https://github.com/receptron/mulmoterminal/pull/1952)** — reloading a tab with a custom
  theme left the terminal's own background on Midnight's dark blue while the rest of the chrome
  took the custom colours. The xterm palette is now repainted when the config arrives, rather than
  being decided from a theme list that is still empty at mount.

### Under the hood

- **[#1936](https://github.com/receptron/mulmoterminal/pull/1936)** — `@mulmoclaude/mulmoscript-plugin`
  4.5.1, which stops a spurious warning on startup.
- **[#1937](https://github.com/receptron/mulmoterminal/pull/1937)** — the guide's header page split
  into an introduction and a reference, with `when` and the substitution variables corrected against
  the implementation.
- **[#1947](https://github.com/receptron/mulmoterminal/pull/1947)**,
  **[#1954](https://github.com/receptron/mulmoterminal/pull/1954)** — two test fixes: the string a
  seeded spawn hands each agent is now pinned, and a Windows CI check that measured elapsed time now
  asks whether a retry happened instead.
- **[#1949](https://github.com/receptron/mulmoterminal/pull/1949)** — dependency update.

## mulmoterminal@4.14.0 — 2026-08-30

> **Setup guide:** [Restart an agent without leaving the cell](https://receptron.github.io/mulmoterminal/guide/en/v4.14.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.14.0.html))

An agent can be restarted in place, a shared app can send a participant only their own rows, and a
`PORT` that an older version baked into the tmux server no longer follows you across upgrades.

### Restart the agent in the cell you are looking at (#1918, #1920)

Changing an MCP server, a plugin or `~/.mulmoterminal/config.json` leaves the agent already running
in a cell with the old view of the world, and the way back was to close the cell, pick the directory
and agent again in the launcher, and find the conversation under **or resume here**. There is now a
restart that keeps all three: same cell, same directory, same conversation.

It is **opt-in on two surfaces** and appears in no cell until you write it in — most people never
need it. A header button takes the new `run: "action"` type with `"action": "restart"`; the keyboard
action is `terminal-restart`, which acts on the enlarged terminal. Neither ships in the defaults.

The shape is decided by tmux, and the cost is stated rather than hidden. Reconnecting to a live tmux
session only **attaches** — nothing is re-read, because nothing is re-started — so a restart has to
reap the tmux session and let the next connection start a fresh `--resume`. That reads the
conversation back from its transcript, which spends real tokens; it is not a free reload. It also
acts immediately, with no confirmation, even mid-turn, the same as `terminal-close`.

No server-side route was added: the mechanism is the close button's existing
`POST /api/session/:id/terminate`, awaited, followed by a retarget onto the same session id. The
ordering is the part that breaks silently if inverted — reconnecting first attaches to the tmux
session that has not been reaped yet, which looks exactly like a restart that did nothing — so it
lives as a pure function in `src/composables/restartSession.ts`, pinned by a unit spec and a mount
spec that both go red when the two steps are swapped.

`codex`, `antigravity`, `grok` and `muse` cells take the same path, each resuming its own
conversation.

### Shared apps: `ownRead` limits a participant's page to their own rows (#1917)

`@receptron/sharedapp` moves to 0.35.0, which adds `ownRead` on a view: the page receives only the
rows the viewer wrote, instead of every row plus a per-row ownership check. The declaration is not a
permission — it makes the page **simpler**, dropping the owner test and the third "still deciding"
state, at the cost of `limit` and of catching a duplicate slug before the row is sent.

The **magazine** template's declaration is deliberately unchanged, and decision 10 in it records why:
while a handful of people are writing, handing the whole collection to every page is what lets the
app say "that URL name is taken" *before* the article is sent. It stops being right when the archive
grows and a page that exists to fix your own article is reading everyone's, bodies included — a read
that grows with the age of the app.

### A `PORT` left behind in the tmux server no longer steals this app's port (#1919, #1921)

4.11.0 stopped the launcher handing MulmoTerminal's own port to every cell, but could not reach the
**tmux server**, which outlives every restart of the app: a `PORT` baked into its global environment
before that fix kept being handed to new panes, so a dev server started in a cell still bound the
port MulmoTerminal was listening on and the browser dropped. Upgrading did not clear it, and the
manual `tmux -L mulmoterminal set-environment -gu PORT` is no longer needed.

Measuring the reported case turned up a second route that was live in 4.13.0 and is not in the issue:
`PORT=<n> mulmoterminal` leaves that value in the server's own environment, so when no tmux server is
running yet, the first spawn's client **creates** one carrying it — and a tmux server keeps the
environment it was started with for life.

Both are closed, by one rule: **the only `PORT` taken away is the one this server is listening on.**
It is scrubbed from a running tmux server's global environment at startup, and never handed to a tmux
client that might create a server. Anything else under that name stays — `PORT=3000 mulmoterminal
--port 34601` still puts the user's 3000 in the cells, and a value admitted that way survives a later
restart that carries no `PORT` of its own, because nothing in the tmux environment distinguishes it
from a leftover. The accepted limit is stated in the code and pinned by a test: a stale value naming
some *other* port is left alone, since it cannot cost this server its address.

Verified end to end rather than argued — an isolated server with a real pane reading its own
environment back, across the leftover, fresh-server, user-value, restart and `worktreeEnv` cases.

### Dependencies (#1922)

`@google/genai` 2.19.0, `zod` 4.5.4, `puppeteer` 25.9.0, `sharp` 0.35.4, `knip` 6.33.0.

## mulmoterminal@4.13.0 — 2026-08-29

> **Setup guide:** [Files beside the terminal, and a path you can insert](https://receptron.github.io/mulmoterminal/guide/en/v4.13.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.13.0.html))

Browsing files stops taking the whole screen, a file's path can be put where you are typing, every
keyboard shortcut is finally listed, and a splitter drag no longer gets swallowed by an embedded
preview.

### "Browse files in the app" opens the pane, not the full-screen view (#1910, #1911)

The path menu's **Browse files in the app** replaced the screen with the full Files view. It now
opens the file pane **beside the enlarged terminal**, enlarging the cell first if the grid is tiled.

The full-screen view is still what a **header button** you wrote yourself opens (`"run": "open"`
with `open.files`), and that divergence is deliberate rather than an oversight: a button can carry
any path, while the pane can only be rooted at the enlarged terminal's directory. One setting, two
destinations, decided by where you came from.

### Right-click a tree row to insert its path at the terminal's cursor (#1859, #1912)

New menu on any row in the file pane's tree: **Insert relative path** and **Insert absolute path**.
The text lands at the cursor in the terminal beside it, for the sentence you are already typing —
`read ` and then the file, instead of typing the path out or fetching it from elsewhere. Relative is
relative to that terminal's directory.

### Settings lists every keyboard shortcut, bound or not (#1858, #1892, #1894)

**Settings → Keyboard shortcuts** previously showed nothing about what could be bound. It now lists
every action MulmoTerminal has, each with its binding or `Not set`, plus a `send` row for key
sequences forwarded to the terminal.

The list is **read-only on purpose**. `keymap` is still written by the `mulmoterminal-keys` skill,
reached from a **Set up shortcuts…** button in the section — and the section now says what the agent
does that the screen cannot: it checks each key against your existing bindings and against the ones
a browser or macOS takes first, which is where a hand-written keymap usually fails. The action
labels are translated (#1894); they had been the only English left in a Japanese screen.

### A splitter drag is no longer eaten by an iframe (#1899, #1907)

Dragging the bar beside an enlarged terminal **stopped following the pointer** the moment the cursor
crossed onto a pane's embedded preview, and **releasing there did not end the drag**: the listeners
stayed armed, so moving back over the page kept resizing with no button held.

Pointer events go to whatever is under the cursor, and nothing inside an iframe reaches the parent
document — not even on `window` in the capture phase. The drag now **captures the pointer**, so every
event for it is retargeted to the separator whatever it passes over.

Three more ways a drag can end were closed with it: `pointercancel` (a captured pointer that is
cancelled sends no `pointerup`), `lostpointercapture` (the browser releases capture implicitly when
the capturing element leaves the document — the pane closing under a held button, and the only one of
the three that arrives at the separator rather than at `window`), and a **second press** on the same
5px bar, which used to open a second drag with its own origin so the two fought over the width.

Worth recording because it is why the report sat unreproduced twice: **the separator tracks the
pointer 1:1, so while the width is free the cursor never leaves it.** A slow drag never reaches the
iframe at all. It takes a fast one, or a width already at its floor — or a preview sitting flush
against the bar, which is the shared-app case the issue was filed from.

### The server serves `::1` as well as `127.0.0.1` (#1893, #1903)

`localhost` resolves to both, and the app answered on only one — so on a machine that resolves IPv6
first, the address the launcher printed was not the address the browser reached. The server now binds
both loopbacks, and the startup probe asks the kernel which family it actually got rather than
inferring it.

### Smaller fixes

- **Copy button on a rendered code block (#1895, #1908)** — `CopyCodeBlock` dropped the `class` it was
  passed, so the button lost its styling whenever the component had a fragment root.
- **Collision warning names the right winner (#1901, #1906)** — when `copy` and a `send` binding share
  a keystroke the warning said only `copy` would fire, which is false: `copy` acts only while text is
  selected, so `send` is what fires when nothing is.
- **Header buttons and chips replace, not merge (#1896, #1904)** — writing them through the config API
  replaces the whole array; the `mulmoterminal-header` skill said "partial merge" and users lost the
  buttons they already had.
- **`questionPaneEnabled` is documented (#1897, #1905)** — it existed in the UI, the skills and the
  coverage test, and in no guide page.
- **`browserUrl` stays on localhost for two reasons (#1900, #1909)** — both are now written down, along
  with what to do when the sign-in flow will not complete.
- **Two grid specs stopped making real requests (#1913, #1916)** — they mounted components without
  mocking `fetch`, so they hit the live server; the guard is now a shared helper.

## mulmoterminal@4.12.0 — 2026-08-28

> **Setup guide:** [The launch panel, and getting your grid back](https://receptron.github.io/mulmoterminal/guide/en/v4.12.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.12.0.html))

A same-day fix for an upgrade that emptied the grid, one launch form that opens beside whatever you
are looking at, a storyboard edit that was silently doing nothing, and OpenRouter prices that had
drifted from the catalog.

### The browser opens at `localhost` again, so your grid comes back (#1889)

4.11.0 started opening `http://127.0.0.1:<port>` instead of `http://localhost:<port>`. Nothing
errored, and the app came up **empty**: the grid layout, the theme, the font size and eleven other
preferences live in `localStorage`, which browsers partition by origin, so a different hostname is a
different drawer. Sessions were all still running in tmux and nothing on screen connected the two.

**If you upgraded to 4.11.0 and your grid was blank, this restores it** — the layout was never
deleted, only filed under the other hostname, and that is the hostname the launcher opens again.

One thing to know if you rebuilt your grid during 4.11.0: that newer arrangement is on
`http://127.0.0.1:<port>` and stays there. Open that address directly to get it back. There is no
way for the app to fetch it for you — measured on Chrome, a page cannot read another origin's
`localStorage` even through an embedded frame, and `requestStorageAccess()` does not change that.

The port fixes that shipped in 4.11.0 are untouched. The second-instance guard still probes the
address the server will bind, and the readiness check still polls the address the server reports
binding — what changed back is only the URL handed to the browser, which is a name your saved state
is filed under rather than a claim about which socket answered. If you set `MULMOTERMINAL_HOST` to
reach the app from another machine, the banner now names that address on its own line.

`localhost` is used only when the launcher has **checked** that nothing else can answer to it.
`localhost` resolves to `[::1]` as well as `127.0.0.1`, and the startup probe never asked about the
first of those — so before opening anything, the launcher now tries to take `[::1]:<port>` too. If
something else already holds it, the browser goes to the address that was actually checked, and the
banner says so and tells you where your layout is filed.

### One launch form, opening beside what you are looking at (#1867, #1890)

The launch form used to be a cell: pressing `+` appended an empty square at the end of the grid, so
the thing you were starting appeared as far from your attention as it could get, and in the zoomed
views it had nowhere to appear at all.

It is now an **overlay at the right edge of the stage**, and it opens the same way in every view
mode — tiled grid, cockpit roster, filmstrip.

- The toolbar `+` opens it on the **workspace** directory.
- Every terminal's header gets a `+` that opens it on **that terminal's** directory, which is what
  the request asked for: starting a second agent where you already are, without retyping a path.
- `terminal-new` in the keymap now opens the panel. `terminal-new-adjacent` is unchanged — still a
  shell in this directory, immediately, with no form.
- A new keymap action, `terminal-new-here`, is the header `+`.

While the panel is open it owns the keyboard, so Escape closes it and typing goes to the form
rather than to the terminal underneath. Closing it returns focus to whatever opened it.

### `presentMulmoScript` replaced a beat and reported success without writing anything (#1880, #1886)

Calling `presentMulmoScript` with `filePath` + `beatIndex` + `beat` — the documented way to replace
a single beat — returned a normal 200 with the usual script payload and **left the file unchanged**.
Nothing in the response told the caller apart from a plain re-display, so an agent editing a
storyboard would report the edit as done.

Two causes, both in the tool's argument handling: the allowlist dropped `beatIndex` and `beat`
before the package ever saw them, so the request arrived looking like a re-display; and even once
written, `script-changed` was not published, so a canvas already showing that file kept the old
content. New files looked fine because the response opens the file fresh — only in-place edits were
affected.

### OpenRouter prices in the model picker match the catalog again (#1849, #1887)

`pricePerMTok` is documented as the provider's published price, and 16 of the 27 OpenRouter presets
had drifted from `openrouter.ai/api/v1/models`, some by more than 2x in either direction —
`gpt-5.6-luna` read 1.0/6.0 against an actual 0.2/1.2, `deepseek-v4-pro` read half its real price.
One `contextLength` was double the real window (`nemotron-3-ultra`, 524288 → 262144).

All 27 now agree with the catalog exactly, read on 2026-08-28 and checked programmatically. The
frontier presets are ordered cheapest-first again, which the price refresh had scrambled.

## mulmoterminal@4.11.0 — 2026-08-28

> **Setup guide:** [Stopping it, and the ports it takes](https://receptron.github.io/mulmoterminal/guide/en/v4.11.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.11.0.html))

A way to stop the server that works from anywhere, an update badge that can actually appear, three
port bugs that had been quietly breaking local sessions, the first code for Campaign Mode, and
shared-app templates that teach a look rather than leaving grey boxes.

### `mulmoterminal stop`, and a Quit button in the browser (#1820, #1823, #1824, #1825)

There was no way to stop a running server other than finding the terminal you started it in. `npx
mulmoterminal@latest` opens a browser, so that terminal is often the one window you are not looking
at — and closing the tab leaves the server running.

Three parts, each usable on its own:

- **The process says its own name.** `process.title` is now `mulmoterminal :<port>`, in both the
  launcher and the server, so `ps` and `pkill` have something to find. The port is in the name
  because overwriting argv erases `--port` and the install path at the same time, and those were
  previously the only way to identify the process (#1823).
- **`mulmoterminal stop` works from any terminal** (#1824). No searching was needed: the server
  already registers itself in `~/.mulmoterminal/instances/<pid>.json` (#1061), which is how the
  launcher can say "already running". It sends SIGTERM so the server's own handler runs — the same
  shutdown Ctrl+C performs — and a new `GET /api/instance` lets the pid be confirmed before
  signalling it, rather than trusting a stale file.
- **Settings → Quit MulmoTerminal**, and `POST /api/shutdown` behind it (#1825). MulmoClaude had
  already answered the same need, so the route name and shape were taken from there rather than
  invented.

### The update badge can now appear at all (#1821, #1826)

The version check ran once, at boot. Under `npx mulmoterminal@latest` the running version *is* the
registry's latest at that moment, so the only check that ever ran could structurally only return
"you are current". A newer version shipping later would make the comparison meaningful — but
nothing looked again, and a server that runs for days never restarts to find out.

The comparison logic was never broken. What was missing was a second look: the check now repeats
every three hours, and the UI re-reads the result.

### Three port bugs, all of them local sessions failing to reach the server

**A widened bind cut the server off from its own sessions (#1834, #1838).** Setting
`MULMOTERMINAL_HOST` to a specific address made hooks fail on every tool call and left the GUI MCP
stuck on "still connecting". The server now also listens on loopback when the primary bind does not
serve it, because that is the address its own clients use.

**`PORT` was ignored, and the error message told you to use it (#1857, #1861, #1873).**
`PORT=34601 npx mulmoterminal` started on 34567; only `--port` had any effect. The same line was
wrong in the other direction too — the launcher exported its own `PORT` to every terminal in every
cell, so a dev server started in a cell tried to bind MulmoTerminal's port and died. The chosen port
now travels to the server as an argument rather than an environment variable, which argv does not
pass to child processes, and `PORT` is read as a request when you set one.

**The second-instance guard never fired on a default install (#1876, #1877).** The launcher probed
the `::` wildcard while the server binds `127.0.0.1`, and a bind only collides with the same
address — so a port a running MulmoTerminal was holding was reported free. The launcher then started
a server that immediately died, while the readiness check got a 200 from the *other* server and
printed "MulmoTerminal is ready" over it.

The launcher no longer guesses which address a port means. The child reports what the kernel
actually bound, over IPC, and every address a launch needs is checked before spawning — including
the `127.0.0.1` that the GUI MCP dials as a literal, whatever the server was told to bind. The URL
it prints is the address it checked, never `localhost`, which resolves to either family.

### Campaign Mode, first code (#1815, #1816, #1817, #1837, #1841, #1845)

Groundwork for running a queue of tasks unattended. Nothing is wired up yet — these are the pieces
the runner will use, each landing with its own tests:

- **Design notes** under `future/`, describing one invariant pipeline and how it sits on the grid
  (#1816).
- **A turn-correlation rule moved to `common/`** so the server can use what the browser already
  knew about whether a finished turn answers what was sent — no behaviour change (#1817).
- **A task's state machine** — phases, terminal states, and the properties each phase holds (#1837).
- **A durable record** of what a campaign did, as an append-only log that folds back into per-task
  state (#1841).
- **A claim registry** deciding path exclusivity: a normalised identifier, compare-and-set, an
  expiring term, and an owner token that fences out a stale holder (#1845).

### The deck editor moved, the canvas keeps up with the LLM, and formulas render (#1846, #1853, #1854, #1855, #1884)

`@mulmocast/deck-web` was deprecated in favour of `@mulmocast/beat-editor`, and the mulmocast
dependencies moved to the 2.x line. This repo never imported either from its own source — they were
declared to satisfy a plugin's peer range — so the change is a declaration following its plugin.

More visibly: **an LLM rewriting a MulmoScript now updates the canvas you already have open**
(#1854). The plugin broadcasts its writes and the host forwards them; previously you had to close
and reopen. With `mulmoscript-plugin` 4.3.0 every beat type is editable, and a single beat can be
replaced without resending the whole script (#1855).

And **TeX formulas render in a `presentDocument` preview** (#1884). `$…$` and `$$…$$` are drawn as
MathJax SVG, which is what the Marp deck side of the same document already did — so the two halves
finally agree. The `$` rule is Pandoc's, so `US$5` and `$5-$10` stay as text. This is a dependency
bump only; the plugin owns the whole feature, and its stylesheet already reaches this app's shadow
DOM.

### The shared-app templates teach a look, not only a declaration

Six of the seven templates carried one line of CSS, and that line was the canvas floor rather than
a style — so the pages an agent produced from them arrived as grey boxes, and a grey booking form
reads as unfinished rather than as plain. A template is copied VERBATIM (the reason its canvas rule
is asserted in the tests), which cuts both ways: three colours from `project-board.md` turn up in
generated apps as literal hex, unchanged.

`templates/design.md` is the reasoning — a palette derived from one hue the author picks for the
app, fluid type, a radius and a shadow that descend with the nesting, and what to do about a CSP
that loads no stylesheet, no webfont and no image. Each template now ships a real sheet at a hue of
its own, and two tests hold that: no two templates may share a hue, and the guide's worked palette
may not reach one.

The palette is `oklch()` rather than hex because hex cannot be parameterised — there is no
`#var(--hue)`. Across the six hues, with one set of lightness and chroma values, every foreground
pair clears WCAG AA with a spread under 0.5.

### A registration could be mistaken for a claim on a project board (#1814)

Reported from a published board. Somebody who had not registered pressed 「これをやります」, was
carried to the name field, registered — and left believing they had taken the work. They had not:
the press they made turned `#me` into 「◯◯ として参加中です」, which was the only change where
they were looking, while the half that mattered sat in `#say` at the foot of a page they had just
been scrolled away from.

One gesture writes once, so the second press cannot be removed; what is removed is not KNOWING
that one is owed. The board remembers the task a refused take was aimed at, carries the reader back
to that row once the registration lands, and puts the next step in the row itself — in three
wordings, because a task taken by somebody else during the typing must not be promised. `#say` now
names the thing that did NOT happen.

### `todo-board` is gone; use `project-board`

The two boards differed only in whether a roster exists, and the lesson `todo-board` was pointed at
for — `uidField` — is used by `project-board`'s `assignments` as well. It shipped as a demo of that
feature; `project-board` was extracted from a board that actually ran, and the one app started from
`todo-board` was hand-built into `project-board`'s shape before the template existed. Six templates
remain.

### Documentation

The launch demo videos are embedded in the README and both guides (#1827, #1828), with a poster
frame so they do not show an empty grey box before playing (#1842, #1847), and placed after the
getting-started block with a lead-in rather than immediately under the banner (#1839, #1840). The
README's opening was reordered so the first two screens answer "what is this" and "does it work"
(#1860), with the GIF ahead of the video because GitHub does not autoplay attached video (#1862).

Dependency updates: #1809, #1865, #1883.

## mulmoterminal@4.10.1 — 2026-08-20

> **Setup guide:** [A scrollbar attached to nothing, and prompts you can copy](https://receptron.github.io/mulmoterminal/guide/en/v4.10.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.10.1.html))

Two fixes you can see, a shared-app preview whose desk actually moves records, an identity that
carries no address, and a test suite with no time budgets left in it.

### A zoomed cell grew a scrollbar attached to nothing (#1762, #1807)

Enlarging a cell from the roster could leave it with a scrollbar that scrolled nothing: the thumb
dragged independently of the terminal, the wheel still reached the agent, and it never went away
until the next resize.

xterm stops drawing a cell that is off-screen, and a resize arriving while it is paused updates the
**row count** immediately but defers the renderer's **dimensions**. The viewport builds its scroll
range from both, so it ends up with the pre-zoom canvas height and the post-zoom content length —
a scroll range that does not exist. On the alternate screen (a full-screen TUI redraws in place)
nothing ever calls `_sync()` again, so it stays wrong. The roster hit it every time, because that
cell was parked at `left: -99999px` until the moment it was enlarged.

Now the fit is **held while the cell is off-screen and run inside the delivery that brings it
back**, so xterm's own paused resize is flushed in the same batch. The rule is a pure function
(`src/composables/terminalFitGate.ts`), and the size handed to the PTY was measured as identical
with and without the fix, in every view state. This is also an upstream xterm.js defect — a paused
resize is deferred and the viewport is never re-synced.

### The prompts pane could be read but not copied (#1806)

A prompt row in the right panel was one big `<button>`, and a browser makes a button's contents
unselectable — so dragging across your own prompt started no selection at all. The button is now
just the header row (time plus the expand chevron, with `aria-expanded` intact), and the prompt
text sits outside it as selectable text. A click that ends a drag-selection no longer collapses the
row, which would have thrown the selection away; that rule is a tested pure function
(`src/components/textSelected.ts`).

### Shared apps (#1797, #1800, #1801, #1802, #1804, #1805, #1808)

- **The pane's desk performs what its buttons say (#1802).** Opening a member or participant page
  in the Collections pane drew the desk's controls and then failed every one of them with
  `read-only` — the member parent was never handed a `perform` port. `transition` / `assign` /
  `withdraw` now run, and the decision is made **on the server, before the write**, by the same
  `readIntentMessage` mulmoserver uses on `/m/` and `/p/`: the author owns the app, so deferring to
  the deployed rules would let the preview succeed at operations the page on screen forbids. The
  ask carries **which page it came from**, writes go out as a batch (rules read the second half of
  a pair with `getAfter()`), and headless `preview` runs still do not perform anything.
- **Identity without an address: `uidField` (#1805, #1808).** An app that spends its document id on
  exclusivity — a shared TODO board where the claim's id *is* the task's id — could only identify a
  person by `emailField`, which publishes an address next to a name on a world-readable row.
  `uidField` says the same thing with no address: the host validates the field exists and is a
  string, keeps it out of the public form (the box is writable and every value written to it is
  refused), and fills it from the session on write. A sixth template, `todo-board`, ships with it.
  It was published as `protocol: "2.0.0"` and walked back to no version at all (#1808), after
  measuring that an old reader already refuses the projection and that nothing reads a minor
  difference; the invariant that makes that safe is now pinned in `publicForm.spec.ts`.
- **A submission that cannot form an ID is refused by name (#1800).** `auth.uid+field` with an
  empty field returned `"<uid>_"` — a *valid* document id — so two different claims by one person
  collapsed onto one document. `missingIdField()` now asks before `recordId()` and names the empty
  field. With `sharedapp` 0.16 a whitespace-only answer counts as missing (stored values are still
  never trimmed), and `submit.stampField` is passed to `writableFields()` so the shared function
  also knows which fields a visitor never chooses.
- **The live-poll desk closes the current question before opening the next (#1801).** The audience
  page shows the lowest-`order` question that is `open`, and the template's desk had only per-row
  toggles — so opening the next question left the previous one open and the audience did not move,
  while the transition returned success and the row read "open". The desk now does it in two
  ordered writes and stops if the close is refused. `SKILL.md` gained the general form:
  `transitions` can only judge one record, so an invariant across records is executed by the page.
- **Which screen the page shows is decided from the data (#1804).** Two published-survey bugs — a
  cancelled submission showing results, and a returning visitor being shown the form again — had one
  cause: the page decided from what happened in *this tab*. Render from `onState` only; `cancelled`
  is a third outcome, not a failure (four templates were reporting "could not send" to someone who
  pressed *cancel*).
- **The audience page absorbs a refusal it cannot avoid (#1797).** A sandboxed page has no
  `localStorage`, `sessionStorage` or `cookie` — all three raise `SecurityError` — so after a reload
  it cannot know it already voted, and `viewer.mine` cannot answer for a composite id. It now states
  the refusal and stops instead of inviting another press, and does not count a cancel or a
  double-press as one.

### Tests (#1737, #1796, #1798, #1799)

- **Waits are named conditions, not time budgets (#1796, #1798).** `test_windows` failed on a
  different spec every run. Counting the hops one spec actually needed showed 1 required against 1
  provided — zero slack — so one extra `await` anywhere upstream read an array before the answer
  landed. All 39 waits in the touched specs are now named conditions, the `settle()` helper is gone,
  and three more specs carrying the same 300ms budget were fixed with them.
- **The suite opens no sockets (#1737, #1799).** Every `request(app)` was a listener on an ephemeral
  port — invisible to a `grep listen(` — and under load they failed with `socket hang up`. All 23
  specs moved to `light-my-request` in-memory injection through an adapter that returns supertest's
  shape, so not one assertion was rewritten to prove a transport change. The two places where the
  adapter differs (empty body, top-level array) are pinned by spec, `supertest` is out of the
  dependencies, and `remoteHost/routes.spec.ts` went from 13 listeners to 1 to 0.

## mulmoterminal@4.10.0 — 2026-08-19

> **Setup guide:** [The machine's own load, in the header](https://receptron.github.io/mulmoterminal/guide/en/v4.10.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.10.0.html))

One number added to the grid header, one pane tidied, a Claude session readable from the phone,
and the shared-app format moved to `sharedapp` 0.13.

### The machine's load, beside the usage gauges (#1786, #1791)

"May I start another agent right now?" is a question about **this machine**, and it was the one
number the grid header did not carry. It does now: `load 334%` sits beside the 5h / 7d windows, as
a **percentage of the cores** — 66.8 runnable processes on a 20-core machine. 100% means every core
has work queued and one more cell slows the ones already running (amber); 200% means everything is
waiting for a core (red). Hover gives the raw 1 / 5 / 15-minute figures, the core count and the
multiplier.

It reads `os.loadavg()` on the host running the sessions, polled every 10 seconds through a new
`GET /api/load`, and the reading it shows is never more than 60 seconds old — a failed poll holds
the last figure through a blip, and a remount gets back the *remainder* of that window rather than
a fresh one. **A host that keeps no load average shows nothing rather than `0%`**: Windows returns
`[0, 0, 0]` there, and an idle machine and an unmeasurable one must not look alike.

Switch it off with `"showLoadAverage": false`, or the checkbox in Settings → **Grid header
read-outs** — a new pane under Appearance.

### The collections pane has one toolbar (#1784)

The bar used to be drawn only in a directory that declared a shared app, so it appeared and
disappeared as you moved between cells and there was nowhere to put anything that was not about an
app. Now the bar is always there and only the individual controls come and go; **expand** and
**close** live in it, and a preview opens by default.

### A Claude session, read from the phone (#1751, #1776)

The phone's remote terminal could only ever show the **current screen** of a Claude cell — claude
runs on the alternate screen, so there is no scrollback to fetch and `capture-pane` returns the
30–41 rows of the pane. The host now answers `getTerminalTranscript`, reading claude's own
transcript instead of the pane, so the phone client can page back through the conversation.

### Shared apps (#1764, #1770, #1774, #1781, #1790, #1792, #1793, #1794, #1795)

- **The headless preview is the pane's preview.** Both run the same `@receptron/sharedapp/view`
  modules that `mulmoserver`'s public page runs, so what an LLM is shown headlessly and what a
  person sees differ only in the chrome the host wraps around them (#1764, #1770).
- **`sharedapp` 0.11 → 0.13.** Live views are declarable and checked (#1790), a projection now
  carries the `protocol` — the publish contract's version — so a document says which rules it was
  written under (#1794), and the deployment/capabilities gate was dropped: the question it asked
  ("what can this deployment serve?") was the wrong one, and the document itself answers the right
  one at the moment it is drawn (#1793).
- **Templates that say who reads the answers.** Some published apps had one public page and no
  place to read what came back; the form-shaped templates now ship all three views (#1774), and a
  live-poll template was added (#1792) and made anonymous (#1795).
- **`aid` cannot be minted twice.** "It is stuck, let me delete the `aid`" is exactly what an agent
  reaches for, and publishing then silently minted a second app. Publish now refuses instead, and a
  partial state is handed the steps that recover it (#1781).

### Fixes

- **A cell's title is read, not generated (#1769, #1772).** The `claude -p` session that existed
  only to write a cell heading ran `git restore` and `git push origin main` in the working
  repository. The title now comes from the transcript, so nothing is spawned to produce it.
- **The launcher no longer comes up empty (#1771).** The saved-directory chips, the WORKSPACE chip
  and a dozen global settings all come from one `GET /api/config` issued once at boot; a backend
  still restarting answered nothing and the row stayed blank until a reload. The request retries.
- **Codex "OR RESUME HERE" shows your own conversations (#1777, #1782).** The cwd filter ran after
  the overall scan limit, so subagent rollouts filled the list and the entries all read
  `Codex session`.
- **`yarn dev`: HTML outside `artifacts/` opens in the Canvas again (#1758, #1775).** The Vite dev
  proxy had no `/htmlfile` entry, so the SPA catch-all answered with the app's own `index.html` and
  the sandboxed iframe failed on CORS.

### Docs (#1767, #1780)

The 4.9.0 guide no longer describes the shared-app work that did not ship in it, and the primary
material that had misled four external reviews was corrected.

## mulmoterminal@4.9.0 — 2026-08-17

> **Setup guide:** [The prompts pane](https://receptron.github.io/mulmoterminal/guide/en/v4.9.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.9.0.html))

One new panel, which answers "what did I ask *this* cell?".

### A pane for the prompts you sent (#1748, #1749)

With several cells running it stops being obvious which one you told what. The three existing
clues each answer with exactly one item — the cell header shows the latest prompt, the Activity
timeline shows what the **agent** ran, and the roster row shows what the agent **said**. None of
them is a list of what **you** asked for.

The new pane is that list. Open it with the **`forum`** button on an enlarged cell ("Show the
prompts you sent this session"); it draws newest-first, is read-only, expands a long prompt in
place when clicked, and keeps up by itself if you leave it open. Claude and Codex.

**It reads what you TYPED, and that is not the agent's transcript.** Measured on a live session: a
prompt sent *while a turn is running* is written to `~/.claude/history.jsonl` within milliseconds
but never appears in the transcript as a `type:"user"` record — it arrives as `queue-operation` /
`attachment` — while text a **skill** injects *does* appear there as a user record. So the
transcript drops the interruptions (the very prompts you forget giving) and adds text nobody
typed. `history.jsonl` carries one line per submission and nothing else, which is why it is the
source.

Three things the review changed after the plan was written, each measured rather than reasoned:

- **`/compact` does not reissue the session id.** A comment in `activity-hook.ts` said it did, and
  a chain of id-mapping had been built on that comment. Measured across every transcript on the
  development machine — 95 compacted, 61 with prompts after the compaction — the session id was
  identical in all of them. The chain was deleted and the comment corrected.
- **After `/clear`, prompts from before the clear are not shown.** The header, the AI title and
  the latest reply all go blank on a clear; this pane alone was still showing the finished
  conversation. The boundary is drawn on **time**, not on the id, because whether `/clear` reissues
  the id could not be measured and an id-based implementation fails toward a permanently empty pane.
- **That boundary is now persisted.** Both the time and claude's id at the moment of the clear were
  in memory and lost on a restart — losing the time resurrects the erased conversation, losing the
  id empties the pane. Both moved onto the `~/.mulmoterminal/cleared-transcripts/` mark that
  already records the clear.

### The pane resumes instead of re-reading (#1750, #1753)

`~/.claude/history.jsonl` is 8 MB on the development machine and was scanned end to end on every
poll. The scan now resumes from where it stopped, reading only what was appended, and everything a
scan reads comes from **one file handle** rather than a path re-resolved per read — a path can
land on two different files across two reads, and a reader that folds a range and then checks
something else about "the file" has no way to say the two saw the same one.

### Fixes

- **The dev server restarted forever on a port collision (#1735, #1736).** A port already in use
  made it exit, which made it restart, which made it exit. It now reports the collision and stops.
- **`collection-plugin` is on 4.2.0 (#1754)**, and a recorded timestamp is no longer editable from
  the pane — it is the server's record, not a field.
- **The Windows PTY specs get a 60-second timeout (#1740, #1741).** They drive a real PTY, and the
  Windows runner is slow enough that the default was the thing failing, not the code.

### Plans and docs

`#1755` records the design for reading a Claude transcript on the phone — the terminal screen
cannot answer it, because claude runs in the alternate screen where tmux keeps no scrollback
(measured: `alt=1 hist=0` on 11 of 12 live sessions). `#1734` is 4.8.5's setup guide.

### Docs housekeeping

Release pages in the guide are renumbered so `nav_order` **descends as the version rises**: the
oldest page is `10000000` and each newer one is one less. Adding a release used to renumber all
fifty pages in both languages — it is now one new file per language, taking the next number down,
and nothing else moves. The large starting point is deliberate: counting down from a small number
would eventually reach the reference guide's own `nav_order`s, and this repo has already been bitten
once by exactly that collision (just-the-docs breaks a tie by title, so the sidebar reordered itself
with nothing erroring).


## mulmoterminal@4.8.5 — 2026-08-15

> **Setup guide:** [Windows shells, tmux 3.7, and Google sign-in](https://receptron.github.io/mulmoterminal/guide/en/v4.8.5.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.5.html))

Windows, tmux 3.7 and the remote host's Google sign-in. **If the tmux one hit you, updating is not
enough on its own** — the setup guide has the single command that recovers it.

The two shared-app changes below are not in that guide yet; they are user-facing enough to want
screenshots, so they get their own page (#1733).

### Windows: a Shell cell died the instant it launched (#1717, #1718, #1720, #1724)

A Shell cell failed immediately on Windows while Claude and Codex cells in the same window were
fine. `$SHELL` is an executable **path**, and Git for Windows sets it to
`C:\Program Files\Git\usr\bin\bash.exe` — that reached PowerShell as a command string and was
split at the first space, so `C:\Program` was reported as an unknown command.

**Quoting alone would not have fixed it.** In PowerShell a quoted path is a string *expression*:
the path is echoed and no shell starts, which is a terminal that opens onto nothing — worse than
an error, because nothing reports it. The call operator `&` is what executes it.

The follow-up removes the parser rather than satisfying it. A shell **this app chose** is now
handed to the PTY as a program with no shell in between; a launcher chip — a command line the
**user** wrote, with pipes and `$VAR` to expand — still goes through one. The asymmetry is
deliberate and by trust of origin, not by platform: on POSIX the `$SHELL -lc` wrapper is
load-bearing, because `-l` is what sources `.zprofile`, and dropping it would quietly lose the
user's login PATH.

### tmux 3.7: every new session died after a worktree was deleted (#1725)

Reported by @michiof. On tmux 3.7, deleting a git worktree could leave the tmux server holding
that directory, after which **every new session on the host died at startup** while existing ones
carried on. Restarting MulmoTerminal did not help: the broken thing was the tmux server, which
outlives the node process.

tmux 3.7 moves the server's working directory to the client's on every `new-session` and never
restores it, and `spawn_pane()` guards its `chdir` on `getcwd()`. Once that directory is gone the
guard skips the chdir entirely, so a later pane ignores `-c` and starts in the deleted path —
where a program that calls `getcwd()` as it starts (the claude binary does) dies on the spot. The
tmux client is now started from a directory this app never deletes; the pane still opens where the
cell asked, verified on tmux 3.2a, 3.4, 3.6a and 3.7b.

Reported upstream as [tmux/tmux#5473](https://github.com/tmux/tmux/issues/5473). **tmux 3.6 and
earlier were never affected**, which is why this arrived with the Homebrew upgrade to 3.7.

### Remote host: Google sign-in lost the credential (#1731)

`firebase` is pinned to `12.16.0`. `@firebase/auth` 1.13.4 added a `visibilitychange` listener
that treats `visibilityState === 'hidden'` as page teardown, so signing in through a popup — which
backgrounds the opener — throws while persisting the credential to IndexedDB. The network call
succeeds and nothing is saved. Reads swallow the same condition and return `[]`; only writes throw.

The upstream fix ([firebase-js-sdk#10300](https://github.com/firebase/firebase-js-sdk/pull/10300))
is merged but not on npm, so pinning is the only route today. The pin carries no caret on purpose:
`^12.16.0` floats to 12.17.x and back onto 1.13.4. Already pinned in the reference host
(mulmoclaude #2912); this release closes that gap.

### Shared apps: see the participants' screen before publishing (#1707, #1726)

A shared app's view is written by an LLM, and until now authors published it without ever running
it. There is now a preview that runs it on the author's own machine, in a frame no looser than the
published one. Slot refill in the meeting-room template moves onto `putItems`'s `itemsFile`, with
`@mulmoclaude/core` at 4.1.1.

### Skills turned off stay off (#1698, #1714)

A skill set to `"off"` in `skillOverrides` still appeared in the Skill menu and in
`GET /api/skills`.

### Issue templates (#1715, #1716)

`.github/ISSUE_TEMPLATE/` now carries a bug report and a "problem or use case" form. The second
asks what you were trying to do and what got in the way rather than for a feature: a proposal
narrows the answer to the one already thought of, and when a proposal is turned down the problem
it came from is thrown away with it.

### Windows CI runs before merge (#1721, #1723)

`yarn test` on Windows now runs on every pull request that touches anything other than docs, plans
and markdown. Fifteen issues had been found only after landing on `main`. Only the tests run —
lint, typecheck and build answer the same on every platform and already run on ubuntu and macOS.

### Two flaky specs (#1719, #1722, #1729, #1730)

`SharedAppPreview` was missing a settle phase and failed only on the slower Windows runner: a
`MessagePort` delivery is not a microtask, and the one call site out of nine that omitted
`await settle()` read its answers before the queue had turned.

`sharedAppPreviewRoutes` opened a real TCP listener per request and failed 2 runs in 6 under
full-suite load — measured at 0 in 20 when run alone. The failures were not timeouts: one returned
**another server's HTML**. It now uses the in-memory `appRequest` helper the repo already has for
exactly this.

## mulmoterminal@4.8.4 — 2026-08-15

> **Setup guide:** [The notification body, and Japanese in the terminal](https://receptron.github.io/mulmoterminal/guide/en/v4.8.4.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.4.html))

Fixes only. Nothing to configure.

### A push notification whose body was your own prompt (#1696, #1710)

The body of a phone push was sometimes **the prompt the user had just typed**, word for word, on
finished turns and blocked ones alike. Reading your own words back says nothing about the turn
that ended.

The body is built from the agent's reply, and the reply was **re-read from the transcript file**;
`buildPushDetail`'s last resort when that read came back empty was the last prompt. Empty reads
are real — measured on this machine's transcripts, a turn ends with no reply at 1.5%–13.5% of
boundaries depending on how a boundary is counted (a turn stopped with ESC, or one that ended on a
tool call, genuinely has nothing to report).

**A `/clear`ed session hit it on every turn afterwards.** `notifyTaskFinished` skips the transcript
read while `clearedTranscripts` holds the session (#1085 — after a `/clear`, our copy is frozen on
the conversation the user ended), and that mark lifts only when *that* file grows. Claude writes to
a different file after a `/clear`, so it never does.

Two changes. The finished body now comes from the Stop hook's own **`last_assistant_message`** —
the reply, carried by the very event that reports the turn ending, so it cannot race the transcript
write, guess the wrong project directory, or miss a session id Claude reissued. The field was
present in every Stop payload captured from Claude Code 2.1.232 and was read nowhere in this repo.
The transcript read stays as the fallback for a Claude Code that predates the field and for codex,
which has no hooks at all. And **the last prompt is gone from the fallback chain**: the body is now
`reply || aiTitle || "the task finished"`, and for a blocked turn `message || aiTitle ||
"waiting for input"`.

Verified by running the new route spec against the old code: five of its six cases fail there with
the body equal to the user's prompt.

### Terminal Japanese arriving as runs of `_` (#1634, #1708)

An agent's Japanese output could arrive as `__________`, with box-drawing characters and `·`
unaffected — an asymmetry that pointed investigations at fonts and renderers.

The substitution is tmux's, at the moment its **client** writes to the pty (`tty_check_codeset`).
A client that finds no `UTF-8` / `UTF8` in the first non-empty of `LC_ALL` / `LC_CTYPE` / `LANG`
replaces every character with no DEC ACS fallback with **one `_` per cell** — two for a full-width
character. A process launched from a GUI inherits launchd's environment, which names no locale at
all.

Two fixes with different reach. The tmux client is now started with **`-u`**, which forces its
output to UTF-8 rather than deciding from the locale — not a guess about the user's terminal, since
the reader of that client's output is our own xterm.js. This is what closes #1634, and it covers a
machine that explicitly names a non-UTF-8 locale too. Separately, on macOS only, `LANG=en_US.UTF-8`
is supplied to a session's environment **when no locale name is present at all**, for everything
else in the session that decides its output encoding from the locale (a curses TUI, Python's
stdout). `LC_ALL` / `LC_CTYPE` take precedence over `LANG`, so an environment that already sets one
is untouched.

### A shared app's publish handed out a URL that does not open (#1697)

`publish` reported the app as open "at /{slug}", but the public page is served from **`/a/{slug}`**
— a bare `/{slug}` route does not exist and falls through to NotFound. The author passes that
string straight to visitors, so this was a broken address rather than an awkward message. The
roster and participant pages were also printed with a literal `/m/{slug}` placeholder instead of
the slug that is already known; the participant page named no address at all.

### The public view's link refusal did nothing on Windows (#1709, #1711)

`openContained`'s symlink defence rested entirely on `O_NOFOLLOW`, which **does not exist on
Windows**: `constants.O_NOFOLLOW` is `undefined` there, and `O_RDONLY | undefined` is `O_RDONLY`,
so the open silently degraded to an ordinary read with no error and no warning. This is what turned
`windows-daily` red from 2026-08-13; two of its three failing cases were the implementation, not
the test.

### Internal

- `github/codeql-action/upload-sarif` pinned to v4.37.7, up from v3.37.1 (#1712). The v3-to-v4
  difference is the runtime only — v4 runs on Node.js 24 — and `upload-sarif`'s inputs are
  unchanged.
- Design notes for shared-app view diagnostics and for previewing a shared app locally before
  publishing (#1701, #1704). No code.

## mulmoterminal@4.8.3 — 2026-08-14

> **Setup guide:** [Answering a question, at the desk and on the phone](https://receptron.github.io/mulmoterminal/guide/en/v4.8.3.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.3.html))

### Answer a Claude question from your phone (#1685, #1693, receptron/mulmoserver#182)

A Claude session that stops on `AskUserQuestion` can now be answered **from the phone**, as a card
under the terminal screen: the question, and every choice as a button
([guide](https://receptron.github.io/mulmoterminal/guide/en/phone.html#question-card)).

**The phone sends neither keys nor bytes.** The host hands it the question as Claude declared it —
header, labels, descriptions, multiSelect — and the phone answers with the option INDEXES. The host
then builds the arrows and Enter against the dialog **it** recorded. So nothing a remote client
sends can reach the PTY as a control byte, which is the boundary `sendTerminalInput` has drawn since
#445, drawn tighter: here there is no free text on the wire at all, except the one case below.

**Answering in your own words** works when a dialog asks one question and takes one answer: the words
go into the dialog's own **Type something** row, sanitized host-side like any other text. Several
questions at once, or a multi-select one, get buttons only — the keystrokes for words would stop at a
review screen or the next question, which is not an answer.

Unlike the pane, **the phone needs nothing turned on**. `questionPaneEnabled` is about a panel that
types into the terminal you are sitting at; on a phone nobody is at that keyboard, and without the
card there are no arrow keys to answer with at all.

One answer wins: the first to arrive claims the dialog, so the pane, the phone and the keyboard
cannot half-answer each other. A question answered elsewhere, a session with no live terminal, or an
answer that only partly reached the terminal are each reported to the phone in words it can act on.

### Answer a Claude question from a pane, without taking the dialog away (#1679)

When a Claude session stops on `AskUserQuestion`, the only way to answer was the terminal's own
arrow-key dialog. Turn on **Settings → Terminal keys → Question pane** and the same choices also
appear as buttons beside the enlarged terminal ([guide](https://receptron.github.io/mulmoterminal/guide/en/features.html#question-pane)).

**The pane does not replace the dialog — it drives it.** Picking a button presses the arrow keys and
Enter in the real dialog, still on screen in the terminal underneath. So whichever end answers first
wins, someone who prefers the keyboard notices no difference, and there is no second source of truth
to keep in step. Multi-question and multi-select dialogs work too, including their Submit row and
review screen; the sequences are measured against the real dialog rather than derived from the tool
schema, which lists fewer rows than the terminal shows.

Nothing new is registered with Claude Code: the choices ride the `PreToolUse` hook that has reported
every tool call all along, and `PostToolUse` is what tells the pane the dialog closed — in the
terminal, in the pane, or with Esc. Off unless asked for, and with the switch off nothing is
published at all, so a question leaves no trace in the browser.

**None of the options fits?** The pane offers a text box for the dialog's own **Type something** row
(#1693), on the one shape it was measured on: a dialog asking a single question that takes a single
answer. What you write becomes the answer, exactly as typing it into the dialog would. Several
questions at once, or a multi-select one, get buttons only.

Claude sessions only, since that is where the hooks are. **Chat about this** stays in the terminal.

### Shared apps stop waiting for a MulmoClaude release (#1675)

The code that turns a repository's `app.json` into the documents a published app is made of
— and the gate that decides what publish refuses — moved out of `@mulmoclaude/core` into
[`receptron/sharedapp`](https://github.com/receptron/sharedapp), published as
`@receptron/sharedapp`, which this repository now depends on.

Nothing an author writes changes, and no published document changes shape. What changes is
the cost of the next change. Adding a key to `app.json`, a check to the publish gate, or a
field to a projected document used to be a change to MulmoClaude, a CI run, a merge, and a
**human npm publish** before the work here could continue. In the 90 days before this, 24
commits went that way — and MulmoClaude used none of that code: it neither writes nor reads
a shared collection.

The collection RUNTIME stays in `@mulmoclaude/core` — discovery, the store, the Firestore
backend, the host seam — because MulmoClaude does use those. The line is declaration to
document; anything touching a live collection is on the other side of it.

It ships as `@receptron/sharedapp` on npm. A git-ref dependency was the plan and does not
work here: MulmoTerminal is itself an npm package and ships `server/`, so every
`npx mulmoterminal` user would clone that repository and run `tsc` before their terminal
started. The gate it replaces is not the one it escapes — releasing it is one package with
no dependents to bump, no plugin peer ranges, no changelog check and no e2e suite.

`test/fixtures/sharedAppGolden/` keeps a picture of the two `{tier}/config` documents, so a
change to what a published app carries shows up as a diff rather than only as a test.

Design: [`plans/done/refactor-shared-app-module.md`](https://github.com/receptron/mulmoterminal/blob/main/plans/done/refactor-shared-app-module.md).

### The staff page can approve, and the people on the roster have an entrance of their own (#1671)

> **Needs a mulmoserver deploy, and every app published again.** `@mulmoclaude/core` 3.15.0
> (mulmoclaude#2891) is in, and it is what projects `write`; until the runtime is deployed and an
> app is published on top of it, its staff page stays read-only rather than guessing.

The staff page shipped read-only: seeing today's bookings was possible from a phone, approving one
still meant opening the owner's Mac. And a `participant` page — declarable since #1667, published
to the roster tier — had no URL after publish, so it reached nobody.

Both are answered here, and **no Firestore rule changed to do it**: `updateWith` already admitted a
writer, a row's own assignee, and a participant editing their own row, with the declared state
machine binding all three. What was missing was the client.

A view may now call, besides `submit`:

```js
await window.__MC_APP_VIEW.transition(cid, itemId, to);  // approve, reject, cancel
await window.__MC_APP_VIEW.assign(cid, itemId, address); // hand a row to a colleague
```

- **The vocabulary is closed and a page cannot name a field.** `transition` moves
  `collections.<cid>.statusField`, `assign` moves `assigneeField`, and nothing moves anything else.
  A general patch would be no less safe — the rules bind either way — but a mis-wired button would
  reach as far as the member's role does, with nothing above able to say what happened.
- **Each audience gets its own transition table.** Staff move along `transitions`, the person who
  booked along `public.submit.<cid>.selfTransitions`. Publishing one table to both would draw an
  approve button on a customer's page that the rules refuse when pressed.
- **The approval notice is written in the same batch as the record**, because the rules require it:
  `mailAgainst` compares the record before and after and demands the status actually moved, so a
  separate write could never have sent one. There is therefore no "approved" state with no notice
  queued beside it — what happens to the queue afterwards is the mail extension's business, not
  something a batch can promise.
- **Being shown the page is not permission.** `/m/{slug}` admits anybody holding a role anywhere in
  the app, so a `viewer` reads the same declaration as the front desk. The projection therefore
  carries the roster's answer — who may write every row, and who only their own — and the page
  hands the view its own address and a capability with the roles already resolved — both, because
  "may approve the rows assigned to you" cannot be drawn without knowing which rows those are. A view never sees a role name, and
  the same answer is applied again to every write. **A staff page published before this is
  read-only until it is published again** — a projection without those lists cannot tell a
  receptionist from an observer, so it refuses rather than assuming.
- **No confirmation dialog**, unlike the public path — the person pressing the button is on the
  app's own roster doing their own work. What replaces it is an account *outside* the frame: the
  page prints what was written, whatever the view chooses to draw about itself.
- **`/p/{slug}`** is the participant's entrance, linked from the public page beside the staff one.
  Not a signed-in branch inside `/a/{slug}`: that page's guarantee is that it draws itself signed
  out and shows nothing of the app's internal vocabulary. The two are not exclusive — an owner who
  also books is on both, and each address shows one face.

Design: `plans/done/feat-shared-app-member-write.md`.

### A shared app can have a page for its staff, not only for its visitors (#1667)

A published app had two faces: `/a/{slug}` for anonymous visitors, and `/staging/{aid}`, which
means "deployed, not yet published". A receptionist wanting today's bookings on their phone had
nowhere to go — and using staging after publish makes the live app and an unreleased version
indistinguishable.

`app.json` now declares pages per audience, generalising `public.view` (which still works and
normalizes into the first row):

```json
"views": [
  { "id": "public", "audience": "public", "path": "views/booking.html", "collections": ["slots"] },
  { "id": "desk",   "audience": "member", "path": "views/desk.html",    "collections": ["bookings"] }
]
```

`audience` decides which document the page is published to and therefore who may read it — a
Firestore rule cannot hide a field, so "the front desk sees this" is a **place**, not a filter.
`member` pages go where only a role-holder can read them, `participant` pages where the whole
roster can, and `public` keeps `config/view`. Splitting the data alone would not do it: the HTML
itself carries the app's internal vocabulary — status names, review-note headings, how work is
assigned.

Deploy stages the pages beside the schemas, so the roster can try the staff page at
`/staging/{aid}` before any customer sees it, and publish promotes exactly that — **never the
working tree**, so an edit made after the last deploy cannot go live unreviewed. A page dropped
from `views` is deleted at both ends rather than left readable.

**What a staff page is handed is not public data**, and publish says so in its output. The
argument that makes a public view safe — it can only carry off what any stranger could already
fetch — does not hold for the real records. The platform does not stop an owner's own page from
moving an owner's own data, and does not pretend to.

Needs `@mulmoclaude/core@3.14.0`, the Firestore rules from mulmoserver#168 (deployed), and the
`/m/{slug}` runtime from mulmoserver#169. Design and open questions:
[`plans/done/feat-shared-app-member-view.md`](https://github.com/receptron/mulmoterminal/blob/main/plans/done/feat-shared-app-member-view.md).
Writing from a member page — approving a booking, reassigning it — is not in this release.

### Someone who booked can take their own booking back (#1695)

A shared app's visitor could add a row and then had to ask the owner to remove it. An app can now
declare `selfDelete`, and the person who created a row gets a way to withdraw it — the collection it
belongs to reopens, so the slot is free again.

Withdrawing is the visitor's own row only, and it is a different act from the owner's "cancel": the
owner is deciding for somebody else, so the two are worded and confirmed differently rather than
sharing one button. Enforced where it has to be — [`firestore.rules`](https://github.com/receptron/mulmoserver), not here.

### Fixes

- A `lint` summary drew one block for a count of **zero**, so the emptiest row looked like the
  smallest non-empty one (#1676).
- Tests that reach the server through supertest were each starting their own listener, which could
  land a request on the wrong one (#1677).

### Under the hood

- `lint` is split into a **local** and a **CI** script, because the two want opposite cache
  strategies — cold 62.8s → 22.2s locally, and CI back to 110s (#1680, closes #1644). Test jobs
  declare their environment, `node_modules` is cached, and the eslint cache no longer misses a
  dependency (#1687, closes #1686).
- Lint warnings are down to **zero kinds**, with four rules that had been left loose raised to
  errors (#1683, #1689), and four duplicate-code alerts resolved by extraction (#1681).
- Ten finished shared-app plans moved to `plans/done/` (#1691), and the plan for moving the shared-app
  compiler out of `@mulmoclaude/core` is written down (#1674).

## mulmoterminal@4.8.2 — 2026-08-13

> **Setup guide:** [GitHub beside the cell, and a header you can read while it runs](https://receptron.github.io/mulmoterminal/guide/en/v4.8.2.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.2.html))

**Two screens stopped fighting the grid.** The GitHub view no longer takes the whole window to show
one project's issues, and a coloured header no longer becomes unreadable the moment its cell starts
working — with the colours for those states now yours to choose.

### GitHub opens in the cell's pane, on that cell's repository ([#1665](https://github.com/receptron/mulmoterminal/pull/1665), refs [#1664](https://github.com/receptron/mulmoterminal/issues/1664))

The view lists pull requests **and** issues, and it took over the whole screen to do it — reading one
project's issues meant leaving the grid and finding that project in a list of every registered repo.
It is now the **GitHub** view, it opens in the right pane beside an enlarged cell, and it **leads
with that cell's repository**.

Split rather than rewritten: `PrsOverlay` became `GithubPane` (the list) + `GithubOverlay` (the
full-screen frame and its route), the division `FilesPane` / `FilesOverlay` already used. Pane
exclusivity needed nothing new — `paneByCell` already holds one pane per cell, so `"github"`
inherits the rule.

**A block of its own, not a scroll.** A scroll that lands slightly off looks like nothing happened,
it has to re-run on every reload, and a repository with no open PRs and no open issues has nothing
to scroll to — where `No open PRs` at the top still answers "yours: none". The cell's repository is
lifted out into one section carrying both its PRs and its issues, above a rule.

Resolving which repository that is costs no extra request and no `git` subprocess at pane time:
`/api/repo-dirs` serves the reverse map (built from the registered `cwdPresets` by reading each
one's `origin`) and the view already fetches it. The match is **containment** — a cell in `repo/src`
leads with `repo`, and the deepest registered directory wins so nested clones and worktrees resolve
to the one the cell is actually in. Two conditions, both required: the cell's directory is inside a
registered directory that names a repository (so not-a-git-repo, no `origin` and an unreadable forge
all fall out here), and that repository is among the configured `prRepos`, since the lead block is a
section of that list. Otherwise the pane opens in the configured order.

`"prs"` stays a header-config value and `/prs` stays a route (redirecting to `/github`) — both are
things users wrote down, so the rename is the name they *reach*, not the name they *type*.

### The header's colours are resolved per status, and configurable ([#1619](https://github.com/receptron/mulmoterminal/pull/1619), fixes [#1617](https://github.com/receptron/mulmoterminal/issues/1617), refs [#1591](https://github.com/receptron/mulmoterminal/issues/1591))

A cell whose directory set `headerColor` + `headerTextColor` became unreadable **while it was
running**. Measured off the reporter's screenshot rather than described: the header background goes
from the directory's `#8e44ad` to the theme's `#d6e4fb` wash, and the declared white ink stayed on
top of it — **1.15:1**.

A *derived* ink was already dropped in those states; a *declared* `headerTextColor` was returned
before that check ever ran. So:

1. **A declared ink follows the same rule as a derived one** — it applies while the directory's own
   background is what shows. In `working` / `done` the theme's ink is used on the theme's wash, the
   pair they were designed as.
2. **Per-status header colours**, valid in a directory's `.mulmoterminal.json` and in
   `~/.mulmoterminal/config.json` as the default for every directory:

```jsonc
{
  "headerColor": "#8e44ad",
  "headerStatusColors": { "working": "#6d28d9", "done": { "background": "#166534" } },
  "headerStatusTint": "background"   // "none" keeps headerColor while working and done
}
```

`text` omitted derives an AA ink from `background` through the same `headerTextColorFor` a
`headerColor` already uses, so setting one colour cannot produce an unreadable header. There is no
`idle` — `headerColor` *is* idle, and a second way to say the same thing is how one directory ends
up written in two colours. `headerStatusTint: "none"` deliberately does **not** reach `blocked`: that
is the state where nothing proceeds until the user answers, and a switch whose purpose is "keep my
palette" taking the amber off it is an accident waiting to happen.

Both layers are resolved in one place (`common/headerStatusColors.ts`), so every caller asks "what
shows now" instead of combining the pieces itself.

**Not fixed by this**: with nothing configured, the theme's dim chip ink on its status tint measures
1.9–3.1:1 across the four themes. The reported case goes from 1.15:1 to about 2.5:1; naming
`headerStatusColors.working` reaches 12.9:1. Whether to raise that floor for everyone is still open.

### A `finished` push no longer carries the previous turn's reply ([#1666](https://github.com/receptron/mulmoterminal/pull/1666), refs [#1650](https://github.com/receptron/mulmoterminal/issues/1650))

The phone's completion banner read `lastTurnFromClaudeParsed`, which returns the last **completed
exchange** and falls back to the previous one while a turn is in flight. That is the answer handoff
wants and is intended (#254 / #1487) — but push wants "what did the turn that just ended produce",
and the two diverge exactly when **a turn ends without producing a reply**: interrupted with ESC, or
finished on a tool call. `Stop` fires, there is no reply, and the turn before it was announced under
"finished".

Measured on this machine's real transcripts — **11,489 files, 13,200 turn boundaries**: 193
boundaries return an older turn's reply even with the whole turn on disk, and 1,629 do if the read
is one record early, returning stale text rather than `null` so the caller cannot detect it.

A turn-scoped read (conclusions after the newest prompt only) was added and **only claude's push**
uses it; unreadable leaves `null` and falls through to the existing chain (last prompt → AI title →
a generic line). Silence beats confidently showing an old answer. codex is deliberately untouched:
its `task_complete` record carries the reply itself, so the trigger cannot outrun its own data.

The issue stays open on purpose — Web Push **delivery order** is a second possible route that has
not been ruled out.

### Fixes

- **A replayed scrollback no longer starts with `�`** ([#1640](https://github.com/receptron/mulmoterminal/pull/1640), fixes [#1639](https://github.com/receptron/mulmoterminal/issues/1639)). The bounded tail already guarded a cut landing inside an escape sequence, but `slice` counts UTF-16 code units, so a cut between the halves of a surrogate pair kept the low half alone — legal JS, serialised without complaint, and visible as `U+FFFD` at the top of the screen restored on reattach. The guard now skips the orphan before the escape scan runs, and keeps the pair intact when the cut falls in front of it.
- **A new document can no longer overwrite an existing one** ([#1624](https://github.com/receptron/mulmoterminal/pull/1624), fixes [#1623](https://github.com/receptron/mulmoterminal/issues/1623)). `saveNewDoc` built `artifacts/documents/YYYY/MM/<prefix>-<rand>.md` from 32 bits of randomness, with the prefix coming from the LLM's title — so documents from one month sharing a prefix shared a 32-bit namespace — and wrote with a plain `writeFile`, which replaced the loser silently and returned success. The id is now 64 bits from `randomBytes(8)` (matching MulmoClaude's `shortId()`) and the write uses `flag: "wx"`, retrying on `EEXIST` and throwing after five attempts rather than giving up quietly.

### Under the hood

- **`yarn lint` caches** — 57.8s to 4.2s locally ([#1645](https://github.com/receptron/mulmoterminal/pull/1645), refs [#1644](https://github.com/receptron/mulmoterminal/issues/1644)), and the dead-code scan caches yarn too ([#1621](https://github.com/receptron/mulmoterminal/pull/1621), refs [#1618](https://github.com/receptron/mulmoterminal/issues/1618)).
- **The Windows daily job is green again** — five specs, three causes ([#1654](https://github.com/receptron/mulmoterminal/pull/1654), refs [#1653](https://github.com/receptron/mulmoterminal/issues/1653)).
- **`yarn lint:summary`** reports lint findings as a report rather than a wall ([#1647](https://github.com/receptron/mulmoterminal/pull/1647)).
- **Shared collections and shared apps** continue under the surface and are **not documented yet** — that work gets its own release entry and guide page when it ships. Nothing in an existing setup changes because of it.

## mulmoterminal@4.8.1 — 2026-08-10

> **Setup guide:** [A server that stops running out of terminals](https://receptron.github.io/mulmoterminal/guide/en/v4.8.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.1.html))

**A server that had been up for days could no longer open a terminal at all.** Every spawn leaked
two file descriptors on macOS — one of them a whole pseudo-terminal — so the count climbed until it
hit `kern.tty.ptmx_max` (511 by default) and every new session failed with
`forkpty: Device not configured`. Alongside it, two of the four things 4.8.0 said were missing from
per-folder collections have landed.

### The PTY file-descriptor leak ([#1597](https://github.com/receptron/mulmoterminal/pull/1597), fixes [#1595](https://github.com/receptron/mulmoterminal/issues/1595))

`node-pty` is pinned to `1.2.0-beta.15`. Nothing in this repository could fix it: the leaked
descriptors are opened by the native addon and never reach JS. The issue proposed calling node-pty's
`destroy()` from every `kill()` site, but measurement showed that reclaims nothing — the master it
closes is already closed by node-pty's own exit path. The two real mistakes are both in that
library's macOS `pty_posix_spawn`: the parent's slave descriptor is never closed, and the `low_fds`
cleanup loop skips index 0, which the guard loop leaves as the only entry it took. That second one
holds a whole pseudo-terminal against the system limit.

Verified on a live server rather than in isolation: six real terminal sessions opened and closed left
six pseudo-terminals held on `1.1.0` and zero on the beta. `test/server/session/pty-fd-leak.spec.ts`
counts real descriptors — both classes, since either mistake could return alone — so it keeps
answering the question for whoever upgrades node-pty next. macOS only; the bug is in that platform's
spawn path.

One upstream defect remains and is documented rather than worked around: the beta's cleanup loop
still reads out of bounds if `posix_openpt` fails three times in a row. `1.1.0` has the same read on
that path *and* leaks, no published version bounds the loop, and the trigger is a system whose
pseudo-terminals are already exhausted — the state this release removes.

### Per-project feed refresh and per-card project scope ([#1590](https://github.com/receptron/mulmoterminal/pull/1590))

Both items were blocked on the shared library and shipped as core 3.2.0 / collection-plugin 3.1.0.

A collection that refreshes by dispatching an agent can be scheduled in a project folder again. The
seed prompt addresses records root-relatively while the worker used to start in the host's
workspace, so a project's scheduled refresh wrote into the **workspace's** same-named collection —
silently, since both paths exist. core forwards the root now and it becomes the worker's cwd. The
calendar stays workspace-only: a Google grant is user-scope, so a per-project sync would need a
per-project answer to "which account".

A card's binding is fixed to the project it was made in, instead of following whichever surface is
active — which is why a card built in project A showed project B's records after the app moved.
Everything project-dependent goes through the scoped resolver; what is per-surface rather than
per-project (navigation) is built outside it.

A feed collection's ignored records are now a warning rather than a portability blocker: a feed's
records are a cache the clone re-fetches, so the cost is a refresh, not the data. Ordinary
collections keep the blocker.

### The agent hears the portability verdict; the phone can list projects ([#1585](https://github.com/receptron/mulmoterminal/pull/1585))

A successful `putSchema` carries a `portability` field beside `written: true`. It is `putSchema` and
nothing else, because that is the only action that can change what the check reads — creation is a
plain file write the engine never sees. Quiet by construction: a clean collection is not mentioned,
and a check that cannot run changes nothing about a write that did happen.

`listCollectionProjects` returns `{ id, label }`, workspace first, and deliberately not the `cwd` the
browser's listing carries — the phone is genuinely remote, and an absolute root in a command or
artifact publishes the user's home directory over the wire. `docs/remote-host-protocol.md` records
the three rules: an opaque id is never a path, omitted means the host's workspace, and an
unresolvable id is an error rather than a fallback. The phone's own picker is still not in this repo.

`POST /api/config` now reports when the saved-directory list actually moved, and the watcher sync is
pulled forward instead of waiting out the 60-second poll — long enough that a new project's first
collection read as broken rather than pending. Compared by path, so a relabelled preset wakes
nothing.

### Header chips follow the directory's ink ([#1592](https://github.com/receptron/mulmoterminal/pull/1592), fixes [#1591](https://github.com/receptron/mulmoterminal/issues/1591))

With a saturated `headerColor`, the model/context badge and the usage chip stayed on `text-dim` and
could sink into the background while the path and title beside them followed correctly. The
`--cell-header-fg` chain those two already used is now a single named constant, and the three
stragglers are connected to it. Unset directories fall back to `--text-dim`, so nothing moves.

### Also

- The toolbar's Collections door wears the pane's own icon ([#1594](https://github.com/receptron/mulmoterminal/pull/1594)).
- Documentation: the Collections pane's browser verification is recorded ([#1593](https://github.com/receptron/mulmoterminal/pull/1593)), and the 4.8.0 notes say plainly not to put a collection in a project folder yet ([#1588](https://github.com/receptron/mulmoterminal/pull/1588), [#1589](https://github.com/receptron/mulmoterminal/pull/1589)).

## mulmoterminal@4.8.0 — 2026-08-10

> **Setup guide:** [Collections in the cell, and tasks that catch up](https://receptron.github.io/mulmoterminal/guide/en/v4.8.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.8.0.html))

**The visible half of the collection-project work, plus a scheduler that stops losing runs.** 4.7.6
taught the collection engine to resolve a root per request; this release puts that on screen as a
**Collections pane per cell**, scoped to the directory that cell is open in. Separately, built-in
scheduled tasks now persist their runs and catch up at startup, which is why a dev worklog someone
enabled could go for days without producing a page.

> **Do not put a collection in a project folder yet.** The per-folder feature is **not finished** —
> keep collections in the workspace. Missing: **scheduled refresh for a project's collection** (§3.5
> below — written and reverted, because an agent-ingest refresh scheduled for a project would have
> written into the *workspace's* same-named collection), **phone access** to a project's collection
> (no picker there), **two projects' cards in one panel** (needs an unreleased
> `@mulmoclaude/collection-plugin` built against core 3.1.0), and **a live browser check of the
> pane**. Nothing here affects a collection already in the workspace.

### A Collections pane per cell, scoped to its directory ([#1573](https://github.com/receptron/mulmoterminal/pull/1573))

The pane sits in the cell's right-pane selector beside Canvas / Tools / Files and lists the
collections of that cell's folder. **No project picker is needed** — a Project *is* a directory
(`plans/project-architecture.md` D2) and a cell already names one.

Navigation is contained in the pane. The collection plugin's views navigate through one global
binding, which until now meant "the full-screen overlay", i.e. the app's route: left alone, a click
in a side pane would have moved the whole app, and two cells on different projects would have shared
one "open collection". `collectionNavSurface.ts` is a stack of surfaces mirroring the teleport-target
stack beside it and for the same reason — surfaces nest, so the innermost wins and unregistering
restores the previous.

### Per-root watchers and project-aware completion bells ([#1580](https://github.com/receptron/mulmoterminal/pull/1580))

The completion watcher mounted ONE generation, for the workspace, so a collection in a project folder
got **no completion bells and no live refresh** when an agent wrote a record directly — the canonical
authoring path. core 3.1.0 supports a generation per root concurrently; this wires one per root the
server serves: the workspace plus every saved `cwdPresets` directory. **"Open" means "served by this
server", not "on screen"** — a saved directory is watched whether or not a cell shows it.

Also fixes the pane button showing on a cell whose directory has no collection tools.

### "Would this collection survive a clone?" ([#1582](https://github.com/receptron/mulmoterminal/pull/1582))

`GET /api/collections/:slug/self-containment`, project-scoped like every other read. Five rules, each
named for what breaks on the **other** machine: `user-scope` (the skill is in `~/.claude/skills`, so
the clone gets whatever that machine has) and `data-ignored` (schema committed, records gitignored —
reads as an empty collection) and `sqlite-store` (one binary file git cannot merge) are blockers;
`csv-runtime` (the file travels, the DuckDB runtime must be there too) and `no-primary-key` (4-byte
random ids, so two machines can mint the same one) are warnings; `not-a-repo` is informational.

§3.5 of the handoff plan was attempted in the same branch and reverted.

### Staging is workspace-only, and the agent is told so ([#1578](https://github.com/receptron/mulmoterminal/pull/1578))

Takes `@mulmoclaude/core@3.1.0`. `skillsStagingDir` returns the staging path for the managed
workspace and **`null`** for every other root. Staging exists to route around the `.claude/`
permission gate: the agent writes drafts to a plain data dir and a bridge mirrors the allowlisted
files across. A project folder has **neither gate nor bridge**, and the engine reads staging *first*
for a project-scope collection — so a stray `data/skills/<slug>/` shadowed the committed skill in a
repo whose whole point is to be self-contained. `manageCollection`'s `schemaDocs`, which the agent
reads before authoring, now says which directory to write in for which scope instead of an
unconditional "author under `data/skills/<slug>/`".

### A `presentCollection` card fetches its own session's project ([#1579](https://github.com/receptron/mulmoterminal/pull/1579))

Reported from a real session: an agent in a project folder created a collection there successfully —
`putSchema` wrote it, `queryItems` read 168 records — and `presentCollection` then rendered
**"Collection not found"**. The tool call succeeded and the card failed, which is the worst shape for
this to take. The card self-fetches by slug through the global binding, which scopes to the active
surface; with no Collections pane open there was no surface, so the fetch went to the workspace. The
canvas is a surface too and now says so: it shows one session's cards, that session has a directory,
and that directory is the project its cards belong to. It registers with a project and **no `nav`**,
a new shape the surface stack allows.

### Scheduled tasks catch up after the server was off ([#1583](https://github.com/receptron/mulmoterminal/pull/1583), fixes [#1581](https://github.com/receptron/mulmoterminal/issues/1581))

System tasks (dev worklog, feed refresh, calendar sync) were registered directly on the task-manager,
which fires an interval schedule only on UTC-midnight-aligned boundaries. A 6-hour task could
therefore run only during the one tick minute at 00/06/12/18 UTC, and a server that was off, asleep
or restarting through that minute skipped the run **forever** — nothing recorded that a window had
passed, and nothing in the UI or API could say so.

They now go through `@mulmoclaude/core/scheduler`'s persistence adapter, the same path MulmoClaude
uses: `config/scheduler/state.json`, startup catch-up per each task's `missedRunPolicy`, and an
execution log under `data/scheduler/logs/`. The worklog uses `run-once`, because its own window is
`[lastRunAt, now]` — one catch-up run already covers everything missed, and `run-all` would spawn
several batches summarising the same period.

**A task the state file has never seen is seeded at boot**, which is not something MulmoClaude does:
`computeCatchUpPlan` reads a missing entry as "just registered" and enumerates nothing, and because
nothing is then written the next boot reads it the same way — the reported bug surviving its own fix.
The seed writes `lastRunAt` with `totalRuns: 0`, so nothing claims a run happened, and it lands
before `initScheduler` because the adapter holds the state map in memory and rewrites the whole file
on each save.

User tasks still fire forward only (as in MulmoClaude), but every run is now recorded with the
turn's **real** outcome rather than "the spawn returned" — MulmoTerminal has the same completion-hook
seam MulmoClaude uses, so a scheduled chat that dies on its first turn is filed as a failure.
`spawnScheduledWorker` gained an `onComplete` hook for it; the hook map holds one hook per session,
so the recorder shares the existing failed-worker hook rather than replacing it. Two read-only routes
report all of it, shaped like MulmoClaude's `schedulerTasks.ts`: `GET /api/scheduler/tasks` (system
and user tasks, each with `origin` and execution state) and `GET /api/scheduler/logs`
(`since` / `taskId` / `limit`, capped at 500).

The tick loop deliberately starts **before** the adapter has registered its tasks. Both orderings
lose something and they are not symmetric: a user task is one-shot — "remind me at 09:00", with no
catch-up in either host — so a tick it misses is a reminder that never happens, while a system task's
work survives a missed run (the worklog's window is `[lastRunAt, now]`, feeds dedup on
`lastFetchedAt`, calendar on `lastSyncedAt`).

### Documentation

- **Two guide screenshots retaken, and every image indexed** ([#1410](https://github.com/receptron/mulmoterminal/pull/1410)). `cockpit-roster.png` showed a maintainer's real instance — project names in the roster, real PR numbers in the enlarged pane — and `grid-cell-live.png` caught Claude Code's startup banner with an account email. Both retaken on 4.7.5 with the same framing (the live-cell shot narrowed to a header close-up, since its job is to make the two cost badges readable), and `docs/guide/images/README.md` now indexes all 74 images.
- **4.7.6 release notes and setup guide** ([#1577](https://github.com/receptron/mulmoterminal/pull/1577)).

## mulmoterminal@4.7.6 — 2026-08-09

> **Setup guide:** [Groundwork for collections outside the workspace](https://receptron.github.io/mulmoterminal/guide/en/v4.7.6.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.6.html))

**An infrastructure release.** No screen changes, no setting is added or removed. The work is in the
collection engine's root handling: it assumed one shared workspace and now resolves a root per
request, which is the groundwork for a collection living in any project directory rather than only
in the workspace. The client half — the UI that would let you pick a project — is not built, so
nothing in the browser sends a project yet.

### Collections can be served from any known project ([#1572](https://github.com/receptron/mulmoterminal/pull/1572))

A request may name a project with `?project=<opaque id>`, and the collection routes serve **that**
root instead of the shared workspace. Absent the parameter, everything behaves exactly as before.

The id is the security boundary. It is **opaque** and resolved against directories the app already
knows — the workspace plus the saved `cwdPresets` — because the engine's `resolveDataDir` guarantees
containment only *within the root it is handed*, so the root itself must not be attacker-controlled;
a path parameter would have turned every collection route into an arbitrary-directory reader.
Deriving the id from the path (a truncated digest) also keeps host paths out of the browser, out of
URLs and out of logs, and needs no registry, since the list of projects is already `cwdPresets`.
`GET /api/collection-projects` lists what a request may name — deliberately **outside**
`/api/collections/*`, both because MulmoClaude's `apiRoutes.ts` is the naming authority there and
has no project concept to match, and because it would shadow `/api/collections/:slug` for a
collection someone named `projects`.

A slug is unique only *within* a root, so everything keyed on one alone was re-keyed by
`(root, slug)`:

- **View tokens** carry the root and are checked against the root the request resolves, so a `tasks`
  token minted in one project is unusable against another project's `tasks`. The minted `dataUrl`
  carries the project too — the iframe fetches it verbatim, and a URL without it would resolve to
  the workspace, against which the token is invalid, rendering an empty 401 instead of the records.
- **The thumbnail cache** keys on the root. Two projects both holding `data/pic.png` is the normal
  case, and the cached value is the image **bytes** — a path-only key served one project's picture
  inside another's view.
- **The view-query concurrency cap** keys on the root, so one project's dashboard cannot spend
  another's budget.

An unknown project answers **400**, not 500 — a typo in a query parameter is the client's error —
and **401** inside the view-token middleware, where a request whose root cannot be resolved has no
valid token by definition. `test/server/backends/collectionsProjectScope.spec.ts` is the assertion
the previous architecture could not express: two roots, each owning a `tasks` collection, read and
written through the same routes without bleeding into each other.

### A root is resolved per request, and the engine is left none ([#1571](https://github.com/receptron/mulmoterminal/pull/1571))

Behaviour unchanged — every request still resolves to the shared workspace — but
`configureCollectionHost` now binds `workspaceRoot: null`, so `getWorkspaceRoot()` **throws** instead
of guessing, and every engine call names its root through the new `server/infra/project-root.ts`:
one choke point, so serving a second root changes one function rather than the ~30 call sites this
touched.

The ceremony for a no-op is the point. With one root, a forgotten `opts.workspaceRoot` resolves
correctly by accident; with one root per project it is not a crash but a read or write of another
project's data, with tests green, types green and nothing logged. Turning the fallback into a throw
is the only way to know the threading is complete — and it immediately caught two missed call sites:
the custom-view i18n read, and the thumbnail resolver's containment check, which is a security
boundary and must check against the root the request resolved rather than whatever happened to be
bound.

Shapes worth knowing: injected-dep modules are bound per scope (`buildRemoteViewFor(scope)` and
friends) so no dep interface changed; `manageCollection`'s binding takes the root as a **getter**,
since the tool is built at module scope before boot binds anything; the completion watchers are
started with an explicit root, because without one they would throw `COLLECTION_ROOT_REQUIRED` on
first discovery into a fire-and-forget `.catch` and leave every collection bell silently dead; and
`resolveProjectRoot` **refuses** a `?project=` parameter rather than ignoring it, since ignoring it
would serve one project while the client asked for another.
`test/server/infra/projectRoot.spec.ts` pins the throw — binding a string root again would restore
the silent fallback and every other test would still pass.

### `@mulmoclaude/core` 3.0.0, then 3.0.1 ([#1570](https://github.com/receptron/mulmoterminal/pull/1570), [#1576](https://github.com/receptron/mulmoterminal/pull/1576))

Core 3.0.0 is the release that makes the collection engine safely multi-root (a host may bind
`workspaceRoot: null` and pass an explicit root per call). No MulmoTerminal source changes were
needed for the bump itself; 3.0.1 is a follow-up patch.

The bundled plugins moved with it because a caret does not float across a major: left alone, six of
them would have pulled a **nested `core@2.x`** beside the top-level 3.0.0 — and since `html-plugin`,
`markdown-plugin` and `accounting-plugin` import `@mulmoclaude/core/plugin-vue`, the bundle would
have carried **two copies of a Vue-side runtime**, which is how a plugin registers into one copy
while the host reads the other. Verified as exactly one copy of core in `node_modules`. Two breaking
changes were absorbed with no source change: `isContainedInWorkspace` was removed from
`@mulmoclaude/core/collection/server` (zero callers here), and `CollectionHost.workspaceRoot` widened
to `string | null` (we pass a string).

Also landed with that PR are the design notes the work runs on: `plans/project-architecture.md` — a
Project is an existing directory rather than a new abstraction, and collections / accounting / wiki /
resources are **one** problem, a boot-time root binding that wants to be a per-request root resolver
— and `plans/feat-collections-project-root.md`, the consumer-side plan.

### Documentation ([#1569](https://github.com/receptron/mulmoterminal/pull/1569))

The 4.7.5 changelog entry and the dated `docs/guide/{en,ja}/v4.7.5.md` setup guides, merged after
that release's tag.

## mulmoterminal@4.7.5 — 2026-08-09

> **Setup guide:** [Settings you can find, in a language you read](https://receptron.github.io/mulmoterminal/guide/en/v4.7.5.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.5.html))

**A release about Settings.** It had grown to twenty-four headings in one scroll, all of them in
English, with a button that started a live agent session the moment it was pressed. Three reports
about the same screen, all from the same week.

### Settings is a sidebar of grouped sections, not one flat scroll ([#1563](https://github.com/receptron/mulmoterminal/issues/1563), [#1565](https://github.com/receptron/mulmoterminal/pull/1565))

Twenty-four headings stacked in a single 560px-wide scroll, with no grouping, no search and no table
of contents. "Notification sounds" was the eighth heading down, and the report that opened #1563 is
someone who went looking for it and gave up.

It is now a left sidebar of **nine groups** — Appearance, Projects, Header & launch, Input, Models &
servers, Notifications, Integrations, Sessions, Help — with one section on screen at a time,
following MulmoClaude's own settings sidebar so a user of both gets the same shape.

Two things were done differently from that reference, because twenty-four entries is not fifteen:

- **The sidebar is a real `role="tablist"` with roving tabindex.** Twenty-four plain buttons would
  be twenty-four Tab stops standing between the dialog and the setting it was opened for — more
  keystrokes than the flat scroll being replaced. Only the selected tab is tabbable; arrows move
  within the list and wrap.
- **Below `sm` the sidebar becomes an `optgroup`'d picker above the section.** Captured at 390px, a
  160px sidebar left about 190px of pane and the notification-sound rows lost their own labels off
  the left edge.

A pane is **created the first time its tab is opened and hidden afterwards, not destroyed**. Opening
Settings for one setting no longer mounts twenty-three sections and fires their requests, while a
value typed but not yet applied — the terminal font field keeps one in a local draft precisely so a
failed save does not lose it — survives a trip to another section and back.

`ShortcutsSection` carried two headings and became `Terminal keys` and `Keyboard shortcuts`: two
sidebar entries are two chances to find the thing. `Voice input`'s server capability probe moved up
to the modal, since a section that hid itself inside a tab would leave an empty pane behind a button.

### Settings speaks Japanese ([#1566](https://github.com/receptron/mulmoterminal/issues/1566), [#1567](https://github.com/receptron/mulmoterminal/pull/1567))

MulmoTerminal had **no host i18n at all**. `vue-i18n` was in `package.json` only because the bundled
`@mulmoclaude/*` plugins run their own; `createI18n` and `useI18n` appeared nowhere in `src/`,
`server/` or `common/`, and every string in the app was hardcoded English. That is the other half of
#1563: a Japanese reader searching the screen for 「音」 or 「通知」 found no such word on it.

- `src/i18n/` holds `createI18n({ legacy: false, fallbackLocale: "en" })`, installed in `main.ts`,
  with `en` and `ja` bundles. **`ja` is typed from `en`**, so a key added to English is a compile
  error until it is translated rather than a silent fallback discovered a release later.
- `src/composables/uiLanguage.ts` is `"auto" | "en" | "ja"`, localStorage-backed like the theme.
  `auto` — the default — resolves through the existing `browserLocale()`, so a `ja-JP` browser comes
  up Japanese with nothing configured.
- A **Language** tab leads the sidebar. It is first on purpose: it is the one setting someone who
  cannot read the rest of the screen has to find first.
- Every string in the modal is translated, `aria-label`s included, and `settingsTabs.ts` now holds
  ids only — the words are `settings.tabs.<id>` and `settings.groups.<key>`, derived the way
  MulmoClaude derives its own.

**Only the Settings modal is translated.** Every other surface is still English and moves later, one
at a time; the Language pane says so on screen rather than leaving a user to wonder.

### A skill button says what it does, and can be cancelled ([#1564](https://github.com/receptron/mulmoterminal/issues/1564), [#1568](https://github.com/receptron/mulmoterminal/pull/1568))

A skill button was an icon and a label. Pressing "Configure notifications…" closed Settings, spawned
an agent session in a new grid cell and sent its first turn — nothing on screen said that would
happen, and nothing said how to undo it. The report is someone who decided they did not need the
setting after all and could not find the way back.

- **A one-line hint under every skill button**, saying an agent does the writing.
- **A confirmation on press**, with Cancel / Start. It names the agent the launcher is set to — not
  a hard-coded `claude`, since the seed is rewritten server-side for codex — says one new terminal
  will open, and says that closing that terminal ends the session.
- **Cancel leaves Settings exactly where it was.** Previously `closeSettings()` ran first, which is
  why there was nothing to go back to; `launch-skill` now fires only on Start.
- `Escape` answers the confirmation first and reaches the modal only on a second press. The
  confirmation is owned by the modal rather than by the button for exactly this reason:
  `useModalKeyboard` binds Escape on the document, so a dialog with its own binding would close both
  on one press.
- Declining returns focus to the button that raised it, found by the **skill it launches** rather
  than by remembering `document.activeElement` — a browser does not reliably focus a `<button>` when
  it is clicked, and Safari does not.

## mulmoterminal@4.7.4 — 2026-08-08

> **Setup guide:** [Your projects, recognisable on your phone](https://receptron.github.io/mulmoterminal/guide/en/v4.7.4.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.4.html))

**A release about the phone.** The picture that tells your projects apart in the grid now tells
them apart on your phone too, and an agent you launch from the phone finally starts instead of
waiting for someone at the desktop.

### A project's icon now reaches the phone ([#1556](https://github.com/receptron/mulmoterminal/issues/1556), [#1558](https://github.com/receptron/mulmoterminal/pull/1558))

The image a directory marks its cells with — `icon` in its `.mulmoterminal.json`, or the favicon
its repository already ships (4.5.0) — now appears in the mulmoserver PWA's **terminal list** and
**terminal screen**, so one project reads as one project on both screens. On the list it takes the
place of the terminal glyph; that glyph's green/grey was the only thing saying whether a session is
live, so the colour moved to a dot on the icon's corner rather than being dropped. A row whose
directory has no icon keeps the glyph.

The browser fetches `/api/dir-icon?cwd=…`. The phone has no route to this host at all — it speaks
over Firestore command documents — so the picture travels **inside the reply** instead:
`listTerminalSessions` gained an `icons` table that rows point into by `iconId`, and
`getTerminalScreen` gained an `icon` holding the src directly. A remote `http(s)` or `data:` icon is
passed through as written; a file inside the project is read and inlined as `data:<mime>;base64,…`.

`iconId` is a **content hash**, so the six clones of one repository — and the nine that share a
copied `public/favicon.ico` — send those bytes once between them. Two caps keep the reply landing:
48 KiB per image, 256 KiB for the table. The second is the one that matters, because the reply is a
Firestore command document that rejects the *whole* document over 1 MiB — an unbounded pile would
empty the phone's session list rather than dim one row, the same failure as
[#1042](https://github.com/receptron/mulmoterminal/issues/1042). Icons are packed in the order the
phone shows the rows, so a budget that runs out costs the bottom of the list. Both numbers come
from measurement rather than guesswork: across the 22 repositories on the author's machine that
carry a detectable icon, the largest was 25931 bytes, the median 4286, and all 22 together come to
148 KB of base64 — nothing reaches either cap.

Two hardenings came out of review, both of which stand on their own. `readIconFile` now **reads no
more than the cap**, so the cap is a fact about the returned buffer rather than a claim about the
file: `stat` then `readFile` was neither, since a file in someone else's repository can become
something else between the two calls. And it opens with `O_NOFOLLOW | O_NONBLOCK` and `fstat`s the
descriptor, which refuses a FIFO left where the icon was — that would otherwise make `open` wait
for a writer and stop this synchronous handler, and the server with it.

Needs the companion UI, [receptron/mulmoserver#144](https://github.com/receptron/mulmoserver/pull/144),
which is already deployed.

### A phone-initiated agent launch now actually starts ([#1535](https://github.com/receptron/mulmoterminal/issues/1535), [#1557](https://github.com/receptron/mulmoterminal/pull/1557))

Launching `claude` or `codex` from the phone opened a cell on the desktop grid and stopped at the
**empty cell-creation form** — agent pre-picked, directory filled in, waiting for someone at the
desktop to press Start. `shell` worked; the others did nothing if left alone.

The grid was what was wrong, not either host: a cell with no session, no command and no launcher
**is** the empty launcher (`isLaunchCell()` says so, and `TerminalCell` renders `CellLaunchForm`
whenever it mounts without a session id) — and that is exactly what `CELL_FOR_AGENT` built for every
agent kind. A one-shot, ephemeral `Cell.autoStart`, consumed by `TerminalCell` on mount, is the
missing way for the grid to say "this cell already knows what it runs; start it". It counts as
occupied while the session id is still on its way, so `switchPage` does not mistake a trailing cell
for an abandoned launcher and `+` does not cancel it, and `setSession` strips the key once the id
lands. Giving the agent cells a `launcher` instead was rejected: that runs the user's command
verbatim on the launcher PTY with no MCP config, which is exactly the line CLAUDE.md draws between a
launcher chip and an agent spawn.

### Codex session discovery stops re-reading tens of megabytes a second ([#1554](https://github.com/receptron/mulmoterminal/issues/1554), [#1555](https://github.com/receptron/mulmoterminal/pull/1555))

A JSONL file is one JSON object per line, but `readSessionMeta` stringified the **whole** codex
rollout to read its first line (`session_meta`). Its caller, `pickFreshSession`, polls once a second
for up to thirty minutes over every rollout from the last two days — measured on the reporter's
machine at **149 files and 37 MB re-read every second** to look at a few hundred bytes. It now reads
the first line only, through the reader module written after
[#998](https://github.com/receptron/mulmoterminal/issues/998), which had line-streaming, tail and
range reads but no "first line only" until now.

**Not an OOM fix.** The crash reports under investigation are all `FatalProcessOutOfMemory`, and a
rollout caps out at 6 MB, so this path alone cannot reach the 4288 MB heap ceiling. The root cause
is still being chased; this is a real waste found along the way.

### Also

- **Dependency refresh** ([#1559](https://github.com/receptron/mulmoterminal/pull/1559)). No
  behaviour change.
- **The 4.7.3 release documentation** ([#1553](https://github.com/receptron/mulmoterminal/pull/1553))
  — changelog entry, the dated setup guide in both languages and three screenshots — which landed
  after 4.7.3 was tagged and so falls in this range.

## mulmoterminal@4.7.3 — 2026-08-08

> **Setup guide:** [Buttons that say they are working](https://receptron.github.io/mulmoterminal/guide/en/v4.7.3.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.3.html))

**A release about controls that do not say they are working.** A button that shells out to git runs
for seconds on a large repository while the screen stays byte-identical to the moment before the
click — so it gets pressed again, and on `+ New worktree` every extra press *succeeded*. Alongside
it, pressing Enter now takes a scrolled-up terminal back to the latest output.

### `+ New worktree` made one worktree per click ([#1549](https://github.com/receptron/mulmoterminal/issues/1549), [#1550](https://github.com/receptron/mulmoterminal/pull/1550))

`git worktree add` checks out the whole tree — about six seconds on the reporter's ~33,000-file
monorepo. For all six the launcher looked exactly as it had before the click: no spinner, and the
button's only `disabled` test was "is the task field empty", with the field cleared *after* the
response landed. `uniqueBranch` takes the next free suffix, so three presses made
`agent/<task>`, `-2` and `-3` — three copies of one working tree.

The same line hid failures: `if (!res.ok) return;` plus an empty `catch` meant a 500 showed nothing
at all. The reporter's actual cause was a base branch that did not exist locally, and reaching that
diagnosis required reading the shipped bundle.

- **One guard for the whole worktree section** (`useBusyAction`), because they all run git in one
  repository where a second command contends on the index lock: the create, each worktree row
  (which waits on up to four `claude mcp add` calls before the cell launches), and each row's
  delete button. Whichever control was pressed shows `progress_activity` and a `Creating…` /
  `Removing…` label; the rest are held.
- **A refusal now says why**, in the server's own words — `{ error }` from the create route,
  `{ ok:false, reason }` from remove — the treatment the folder button got in #1447. The task name
  is kept for the retry.
- **The failure is scoped to the repository it was about.** The directory field stays editable for
  the whole round trip, so a refusal that lands after the user has typed their way elsewhere is no
  longer shown under the new directory.
- **A timeout is reported as a timeout.** `fetchWithTimeout` gives up at 60s while git carries on,
  so "could not reach the server" sent people to look at their network for a worktree that was
  about to appear.
- **An unreadable `200` body is a timeout too, not "the server created nothing."** The deadline
  stays armed across the body, and `jsonBody` absorbs an unreadable one into `{}` — the trap its
  own documentation names from #1300.
- **The running cell's `Discard & remove`** runs through the same guard, and **nothing dismisses the
  confirmation once the removal starts**: the terminal is ended before the route is even called, so
  "Keep worktree" was a promise the cell could not make, and Escape took the failure off the screen
  with it.
- Disabled styling on `wt-start` / `wt-del`, so a button that cannot be pressed no longer looks
  like one that can.

### A cell being removed now looks like it ([#1551](https://github.com/receptron/mulmoterminal/issues/1551), [#1552](https://github.com/receptron/mulmoterminal/pull/1552))

The fix above put `Removing…` on a 12px label inside a dialog, while the cell around it — header,
chips, terminal — went on looking live for the seconds `git worktree remove` takes. The whole cell
now fades through the same class parked cells use (which rides on `.cell-inner` and therefore covers
the header), with one spinner over it naming what is going. The spinner is a **sibling** of that
layer, not a child, so it is not dimmed by what it is dimming. The cell is also made `inert`, so it
cannot be reached by keyboard or read by a screen reader while it is being deleted — measured in a
real browser: 13 focusable controls before, 0 during. The confirmation is replaced rather than faded,
and comes back with its reason if the removal fails.

### Enter returns a scrolled-up terminal to the latest output ([#1546](https://github.com/receptron/mulmoterminal/issues/1546), [#1547](https://github.com/receptron/mulmoterminal/pull/1547))

Scrolling up in a Claude Code cell and pressing Enter left you where you were — unlike an ordinary
terminal, and unlike a **shell** cell here, which was the asymmetry that diagnosed it. Measured with
`tmux list-panes`: Claude Code runs mouse tracking 1003 on the alternate buffer, so tmux forwards
the wheel to the application and the scroll position belongs to Claude Code, with nothing on this
side to send back down (a plain terminal does not return either — the reporter confirmed it in
iTerm).

What is possible is **unwinding the scrolling this app itself synthesised** (#737 / #845): the
notches `report()` sent are counted and the same number is sent back down on submit. Scroll nowhere
and not a byte is sent. Clamped at zero so it can never scroll past the application's own bottom,
and forgotten rather than paid back once the application stops taking the mouse, so a later app does
not receive someone else's scrolling. **On by default**, with a per-browser checkbox in Settings →
Terminal scroll speed.

## mulmoterminal@4.7.2 — 2026-08-08

> **Setup guide:** [The terminal comes back on the right process](https://receptron.github.io/mulmoterminal/guide/en/v4.7.2.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.2.html))

**A reliability release built around one bug**: a terminal view could reattach to the *wrong*
backend process. Found on a live instance, traced through five pull requests, and each layer of it
fixed with the evidence the server already keeps rather than a new metadata store.

Alongside it: worktrees stop piling up as working-directory chips, the cockpit roster gets the
Agent Picker's marks and one border geometry, collection chats can choose their agent again, and
the Windows CI that #1534 turned red is green.

### The reattach chain (#1533)

- **Resume under the key the conversation is RUNNING under** (#1534): the launcher's resume row
  emitted the row's own id — the agent's conversation id — even when the server had already said
  (via `runningKey`, #1467) that the conversation was still running under a different, minted key.
  "Resume it here" then spawned `codex resume <conv>` in a fresh tmux session while the original
  kept running the same rollout, and a cold reconnect could come back on either. `dirSession` also
  gained a **survivor pass**: sessions in `runningSessionKeys()` that `ptys` no longer knows, tied
  back to their directory through the codex/agy/muse conversation logs — without it a worktree with
  a live backend read as free, so the one-session-per-worktree refusal (#1207) stopped firing.
  A Claude transcript whose session survives in tmux is likewise ranked live, so the running
  conversation outranks a merely newer transcript. `ptySpawn` now refuses a session id
  `SESSION_ID_RE` rejects at the one choke point every spawner passes — a live `mt-undefined` was
  found on a machine, a shared bucket unreachable by attach, resume and terminate alike — and the
  idle sweep reaps such an unreachable session at once rather than waiting out a grace no recency
  can satisfy. Also in this PR: per-session-id connect serialization, a re-read of the live entry
  after the admission awaits (the resolve-time snapshot can be a corpse the reap killed
  mid-admission), an endpoint/agent assertion for a live PTY, watcher guards for the muse and codex
  spawn attribution, and the client-side slot-inheritance guard that stopped a reloaded GridView
  handing a Claude cell a closed shell cell's ghost slot.
- **Codex activity re-armed on a restart reattach** (#1538, from #1536): after a server restart
  `ptys` is empty while tmux still holds the session — the state every bare `!live` test misreads
  as a fresh spawn. A tmux attach of a surviving codex took the fresh branch, whose watcher waits
  for a **new** rollout file to appear; the survivor's file already existed, so nothing tailed it
  and the cell's working/waiting flags — and its turn-finished notifications — stayed dead until a
  cold restart. The spawner now tails the hydrated mapping's rollout from the end, with no resume id
  so no second codex starts beside the surviving one, and falls back to the appear-watcher for a
  survivor that never reached its first turn. `restoreOpenTurn` re-reports a turn the skipped
  content leaves open, so a mid-turn survivor is not shown as idle until its turn ends. The codex
  directory tool-group read now uses the session's own cwd (`sessionCwd`), since a restart reconnect
  often carries no `?cwd=` and answered for the default workspace. And claude — the one agent
  endpoint that never asked — got the `clientStillConnected` guard after its admission awaits.
- **A provably foreign tmux survivor is refused at the endpoint** (#1541, from #1537): the
  endpoint/agent mismatch check added in #1534 needs a live `PtyEntry` to compare against, so after
  a restart it had nothing — and `tmux new-session -A` attaches whatever runs in the pane while
  **ignoring** the argv the endpoint's spawner built, after which the recreated entry records the
  *endpoint's* agent. Stale or coerced grid state (`asTerminalAgent` reads any unrecognised value as
  `claude`) could therefore relabel a surviving codex as claude, and every later same-process guard
  would trust the label. A new guard in `admitAgentSession` — the shared choke point for the claude,
  launch, codex and directory-MCP endpoints, before the browser is told a session id — decides from
  what an agent left durably under the session's own key: a claude transcript, codex's rollout
  mapping, agy's and muse's hydrated conversation maps, a grok conversation named by the key. A
  single piece of foreign evidence is a loud refusal; **no** evidence attaches as requested, because
  a shell survivor and an agent session that never reached its first turn both leave none, and
  refusing the unknowable would lock users out of legitimately surviving sessions.

### Working directories

- **A worktree is no longer remembered as a WORKING DIRECTORY chip** (#1543, fixes #1542): the chips
  are auto-recorded from wherever a cell launched, and a worktree launches like anywhere else — so
  every isolated task left one behind, for a directory that is one branch for one task and is
  deleted with it. Nothing pruned the chip when the directory went, either (the close button is the
  only remover), so the row filled with paths that no longer exist and pushed the real projects out
  of reach. Both recording paths are covered — the browser's `recordPreset` and `deriveCwdPresets`,
  which reseeds the list from Claude's history on `mulmoterminal init` — through one predicate in
  `common/worktreePath.ts`. It is anchored on the managed **root** (`GET /api/config` now reports it
  beside `home`, canonicalized, since the browser cannot work it out and `MULMOTERMINAL_HOME` can
  move it) and requires the minted `<repo>-<8hex>` directory, so a path another tool laid out the
  same way — or one a person put under the root by hand — is still recorded. An unknown root records
  the directory: of the two ways to be wrong, an extra chip the user can delete beats a real working
  directory that quietly never appears. Entries already saved are left exactly where they are.
- **One file dialog at a time** (#1528, fixes #1527): clicking the folder button repeatedly opened
  one native OS dialog per click, because a native dialog does not answer until it is dismissed and
  `/api/pick-file` spawns `osascript` / `powershell` / `zenity` per request with nothing stopping
  the clicks in between. There is one OS dialog per machine, so the state behind it is now one
  shared module flag every picker button reads, and the server refuses a second concurrent dialog
  too.

### Cockpit roster

- **The picker's agent mark on every row, and none on a row that runs no agent** (#1532): the row
  wore a non-Claude agent's **name** in a bordered pill (`codex`, `agy`, `grok`, `mu`); it now wears
  the same drawn mark the Agent Picker and the rate-limit gauge use, so one agent looks the same
  wherever it is named. Marking every row makes the default visible, which is where the trap was:
  `Cell.agent` is absent for Claude **and** for every cell that is not an agent session at all, so
  `c.agent ?? "claude"` would have put Anthropic's burst on a `yarn dev` chip. `rosterAgent()` asks
  the cell's kind first — a launcher or command cell is `shell` whatever command line it names, a
  session cell keeps its agent, and a cell running nothing is marked with nothing at all.
- **One border geometry for every row, and a louder cursor** (#1531): the outer ring was 2px for
  `blocked`, 1px for `done` and absent for the other three states. In a vertical list the eye reads
  the difference in **width** before the colour, so three thicknesses read as a rendering bug rather
  than three meanings. Every state now rings at 2px — `transparent` where there is nothing to say —
  as a box-shadow, so the geometry is identical and costs no layout. The 3px left stripe, carried
  without a reason since the roster's first prototype, is gone: once the ring surrounds the row it
  only made one side disagree with the other three. Row spacing went 5px → 9px, since neighbouring
  rings had closed to within a pixel and the column read as one block.

### Collections

- **Choose the agent for a collection chat, and workspace skills on all of them** (#1544): chats
  started from Collections were Claude-only twice over. The three-button toggle had been replaced by
  the pinned favourites, leaving `launchAgent` with **no writer** — frozen at whatever localStorage
  last held, Claude for anyone who never used the old toggle. A compact "Launch with" dropdown now
  shares the row with the pins, offering the built-in agents and only those (`spawnBackgroundChat`
  hosts exactly them: no shell, since a seeded chat needs an agent, and no custom agents, since the
  route builds no custom argv), derived from `TERMINAL_AGENTS` so a sixth agent reaches the picker
  with no second list. The other half: the workspace skills those chats lean on were invisible to
  some agents, and every agent now sees them.

### CI and tooling

- **Windows CI restored** (#1540, fixes #1539): `main`'s Windows daily had been red since #1534's
  merge. `survivorCandidates` takes an already-canonical directory — `dirSession` hands it
  `canonicalPath(dir)` and the pass canonicalizes only the record's side — but the new spec passed a
  raw POSIX literal, so on Windows it compared `/wt/fix-login` against `D:\wt\fix-login` and
  nothing ever matched. Production code was correct; the spec was not. Worse, four of its six cases
  assert an empty result, so they had been passing on Windows for the **wrong reason** — the spec
  was effectively inert there. A case where the record spells the directory another way now pins
  that the comparison is real. Also adds the `settledEntry` refusal branch (the error frame that
  stops the client's reconnect loop) that #1534's review left uncovered.
- **Codex auto-review on the current CLI and model** (#1526, #1529): CLI `0.125.0` → `0.147.0` and
  the Azure deployment `gpt-5.3-codex` → `gpt-5.6-terra`, the balanced model of the current line;
  the old deployment stays for rollback. #1529 then folded in the review of that change — separating
  required secrets from optional overrides, recording that an override deployment name must still be
  one the CLI does **not** recognise as a model (a recognised name revives the namespaced tools
  payload and Azure fails every review with `400 empty_string`), and deleting an api-version note
  that contradicted the block above it.
- **dev.to cover image** (#1530): moved into this public repository, since the private marketing
  repo's raw URLs 404 from outside and the article's cover never rendered.

## mulmoterminal@4.7.1 — 2026-08-07

> **Setup guide:** [The version you are running, on screen](https://receptron.github.io/mulmoterminal/guide/en/v4.7.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.1.html))

**The app can now tell you which build it is**, which until now it could not: the only way to
answer "what am I running?" was `--version` in another terminal, and the header's Update badge
appears only when something newer exists — it never named the version you had.

Alongside it, the Agent Picker stops being six words in one weight, and two remaining ways a seed
prompt could kill a session are closed.

- **The running version, in Settings** (#1524): a **Version** row under the modal's title. An npm
  install shows the version from the shipped `package.json`; a git checkout shows that plus the
  short HEAD **commit**, because there the version is only whatever was last released and the
  commit is what identifies the build. When the registry has something newer, the row repeats the
  header badge's notice with its command — the badge is behind the modal while it is open. The
  update check was restructured to make this possible in one pass of the probes: `computeUpdateInfo`
  now returns the facts (`install` / `version` / `commit` / `latest` / `notice`) and
  `computeUpdateNotice` takes the notice out of it, so the launcher's console line is unchanged.
  `readInstallInfo` is the network-free half, which is what runs when the update check is opted
  out — `MULMOTERMINAL_NO_UPDATE_CHECK` / `NO_UPDATE_NOTIFIER` silence the *notice*, not the
  version display, and reading it never leaves the machine. `/api/update-status` gained `ready`:
  the old "notice is null" could not tell *up to date* from *the check has not finished*, which is
  harmless for a badge that draws nothing either way but would have left the commit permanently
  absent. The wire shape moved to `common/updateStatus.ts` and `useUpdateStatus` became a single
  module-level poller, since the badge and the version row are two readers of one answer.
  Requested by [@chikara813](https://github.com/receptron/mulmoterminal/issues/1520).
- **A mark per agent in the Agent Picker** (#1521): each built-in agent shows the shape it already
  wears in the rate-limit gauge — Anthropic's burst, Codex's crossed loops, Antigravity's
  four-point star, Grok's broken X, Muse's M — so an agent looks the same wherever it is named, and
  the marks inherit `currentColor` so the selected row's mark brightens with its label. The two
  options that are not agents get a Material Symbol instead: **Shell** a terminal, and a custom
  agent a slider — deliberately not Claude's burst, since a row indistinguishable from the Claude
  row is the problem being fixed. The label moved into its own span, because a Material Symbol is a
  ligature and its name is real text inside the button.
- **A seed prompt too long for the command line goes to a file** (#1522): `tmux new-session -A … --
  <bin> <args>` refuses a command line past a limit shared by everything on it, and over that limit
  tmux answers `command too long` and **the session dies** — a worse failure than the Windows one,
  and not Windows-only. Measured on tmux 3.7b: one 16,375-byte argument fails, and two 10,000-byte
  arguments fail together, which is what makes the budget the whole line rather than one argument.
  A seed over **4,096 bytes** now goes to a file on every platform. Measured in **bytes**, not
  characters: tmux counts bytes and Japanese is three per character, so 2,000 Japanese characters
  (6,000 bytes) goes to a file while the same count of ASCII does not.
- **A multi-line seed prompt no longer breaks Windows launches** (#1519): `grok`, `antigravity` and
  `muse` put the seed straight on the command line, and `codexifySkillSeed` always produces
  multiple lines — so on a `.cmd` install, launching any of the three with a skill failed with
  `UnsafeArgumentError` every time. The seed is written to a file and the command line carries one
  line naming it. Narrowed to the case that cannot work otherwise: non-Windows is unchanged, and so
  is a single-line seed on Windows. Same bug family as 4.7.0's `--append-system-prompt` fix.
  Reported by [@chikara813](https://github.com/receptron/mulmoterminal/issues/1518).
- **Two duplicate-code alerts closed** (#1525): the guards in front of a collection's record
  actions were copied between the parent route (`POST /:slug/items/:itemId/actions/:actionId`) and
  the view-token route (`POST /:slug/view-data/actions/:actionId`) — action 404, read-only 405,
  record 404 and the `actionVisible` 409. They are now one module, `collectionActionGuards.ts`,
  which is what stops the pair drifting into "the action pushed from a view has a different state
  gate". Behaviour is unchanged: same statuses, same wording, same per-route check order. jscpd
  reports 0 clones where it reported 2.

## mulmoterminal@4.7.0 — 2026-08-07

> **Setup guide:** [Muse, and the GUI tools it was not supposed to be able to reach](https://receptron.github.io/mulmoterminal/guide/en/v4.7.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.7.0.html))

**Muse is the fifth first-class agent, and its cells reach the GUI tools** — the thing the previous
release said was impossible. It was impossible only under a wrong premise: Muse does have MCP,
behind an experimental flag of its own, through a mechanism neither of the other agents uses.

With five agents in the picker, "which one, and what does it cost me" outgrew a table row, so the
guide gains a page for it. And on Windows, every Claude session can start again.

- **Muse as a first-class agent** (#1512): `muse` joins Claude / Codex / Antigravity / Grok in the
  Agent Picker with its own `/ws/muse` endpoint, spawner (`muse --yolo --workspace <cwd>`, resume as
  `muse resume <id>`), session discovery through its SQLite index, and a `mu` badge. The header
  carries the model and context the same way the other agents do, read from the session log's
  `model_completed` records: `Muse · ctx%` plus the token arrows. Point the CLI elsewhere with
  `MUSE_BIN`, override the model with `MUSE_MODEL`.
- **GUI MCP for Muse cells** (#1514): a Muse cell now gets the tool groups its DIRECTORY switched
  on. Muse takes neither a `--mcp-config` URL nor a per-directory config file, so this is a third
  route: MulmoTerminal registers ONE plugin holding all four group servers — `muse plugins install`
  records per MACHINE, so the registration cannot express "this directory" — and narrows each
  SESSION back to its directory's switches. Nothing reaches a plugin's MCP server but its command
  line (its environment is curated to 16 variables, all of Muse's own, and an `env` block in the
  manifest is dropped silently), so the group and port go in argv and the session is ASKED for:
  `POST /api/mcp-resolve` walks the bridge's process tree and matches it against `tmux list-panes`,
  which is exact enough to tell two Muse cells in one directory apart. A group the session is not
  entitled to serves an EMPTY toolset rather than an error, so a cell with one group on does not
  show three broken servers. Verified end to end against a real cell: exactly the four `render`
  tools, and a `presentChart` call writing a real chart into that session's workspace. The bug that
  hid all of it was a route collision — `POST /api/mcp/resolve` was swallowed by `/api/mcp/:sessionId`
  and answered `400`, which the bridge reads as "no session", so the feature failed by serving zero
  tools with nothing logged; the route is now `/api/mcp-resolve` and logs both outcomes.
  Requires Muse's own `MUSE_EXPERIMENTAL_PLUGINS=1`; without it a Muse cell still starts, with no
  GUI tools and one warning.
- **Muse review fixes** (#1513): a resumed session dropped `--workspace`, which is what registers
  the policy-gated workspace tools — the conversation came back without them. The context badge read
  a HIGH-WATER mark (`input_tokens` is the context a call ran with, not an increment), so it never
  came down after a compaction: `ctx 397k` against a live 266k, telling the user to `/compact` when
  they need not; it now reads the last completed call, which is what the codex and grok badges mean.
  The badge poll re-read the whole session log every time — 33 MB after a day, once per cell per
  minute — and now folds through `transcript-fold` as grok's does: 105 ms cold, 2 ms warm, with
  byte-for-byte the same totals. Every sqlite question was a full-table scan filtered in JS,
  including the spawn watcher that asks twice a second for 15 s; all are now `WHERE`-keyed. A claude
  cell paid for muse on every poll through a self-healing fallback that fired whenever a claude read
  came back empty — the normal state of every claude cell before its first turn. And muse looked up
  per-directory MCP config it cannot use, now gated by `readsDirectoryMcpConfig`.
- **A guide page for choosing an agent** (docs): **Which coding agent** covers all five —
  what each needs installed and its `*_BIN` / `*_MODEL` overrides, where its conversations live and
  therefore why only it can resume them, the three different routes to the GUI tools (a per-session
  URL for Claude and Codex, a file in the directory for Antigravity and Grok, a per-machine plugin
  for Muse) and why that is a property of each CLI rather than a setting, and what the header badges
  mean. It also covers the two things that widen what "Claude" means — a `providers` entry for any
  Anthropic-compatible backend, and a `customAgents` entry for your own way of starting Claude Code —
  and why a launch command is none of these. The Agent Picker row in Basics gains Muse and a link.
- **Windows: `appendSystemPrompt` no longer stops every Claude session from starting** (#1516,
  #1517): a Windows command line has no encoding for CR/LF/NUL — CR/LF end the line, NUL ends the
  string — so `escapeBatchArgument` refuses an argument carrying one rather than mangle it, and the
  default `--append-system-prompt` is a 44-line preset. A `.cmd`-installed Claude therefore could not
  be launched at all, on every session, since 2.3.0. There is nothing to escape it INTO: substituting
  the newlines away would hand the agent a different instruction, which is the exact failure the
  throw prevents. The repo already had the answer — `--settings` and `--mcp-config` travel as a PATH
  on Windows because "a path has no quotes and no metacharacters, which removes that layer rather
  than escaping through it" (#813) — and `--append-system-prompt`, added later in #942, was the one
  argument outside that rule. It now uses `--append-system-prompt-file` there; off Windows nothing
  changed. The stated reason for inline (a Docker sandbox that could not read a host path) had gone
  when that sandbox was removed in #1195. Orphan cleanup learned the new file: its name parser was
  `.json`-only, so a `.txt` would never have been swept. The Windows argv test now runs through the
  real cmd-escape rather than checking for quotes — #813 was a quote and #1516 was a newline in a
  flag added two years later, and a test that checks the characters it knows about only catches the
  bug it was written for. Reported by @chikara813, who identified the exact release that introduced
  it.
- **Collection documentation caught up with the code** (#1492, #1510): the places where
  MulmoTerminal's `/api/*` paths deliberately differ from MulmoClaude's are written down rather than
  left to be rediscovered. Documentation and comments only; no runtime change.

## mulmoterminal@4.6.1 — 2026-08-06

> **Setup guide:** [Rooms, and a grid that keeps up with a flood](https://receptron.github.io/mulmoterminal/guide/en/v4.6.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.6.1.html))

Two halves. **The conversation between cells now has somewhere to live**, and **a busy cell has
stopped slowing down the command it is showing.**

Round table (4.6.0) carried one cell's reply into the next cell's input box, and that was all it
was — the conversation existed while it ran and nothing held it. A **room** is that conversation kept
apart from the cells having it, so a person, a shell or a CI job can take part in something that
until now only cells could reach. The limit from 4.6.0 is unchanged and deliberate: no MCP tool, no
way for an agent to discover a room, no way for one to start a conversation. A human seats the cells.

The performance half is a single wrong complexity. `appendBoundedOutput` kept a session's replay
tail by slicing, which flattens, so **every chunk cost the size of the whole tail** — a megabyte of
copying for a few dozen bytes. That was 86% of a core during a flood, and it was CPU not being spent
reading the pty, so the child process waited for its own output to be collected. Six cells running
the same heavy command took 8.2 s; they now take 2.2 s, against a floor of 1.9 s for the six shells
with no app involved at all.

- **Rooms: an append-only log a conversation is kept in** (#1456, #1476): one file per room at
  `~/.mulmoterminal/rooms/<id>.jsonl`, one JSON object per line, plus the HTTP surface
  (`GET /api/rooms`, and `GET` / `POST` / `DELETE` on `/api/rooms/:room`) and a
  `mulmoterminal room list | read | post` CLI that talks to a running server over loopback.
  Everything after `--` is message text, so a post can carry flags. `--from` is a display label and
  nothing authenticates it.
- **Rooms in the browser: see them, enter one, choose another** (#1456, #1483): **Rooms** in the
  toolbar (the forum icon, beside Pull requests) lists every conversation with its messages and a box
  to post into yourself — the same door a shell uses, since the agents are typed into by the runner
  and can call nothing. A cell's forum menu reaches the running table's room with **read the
  conversation**. The picker's **room** box does naming and reuse together: empty mints
  `table-2026-08-06-…`, a name that already exists **continues** that conversation, and the seats read
  the earlier turns back before they speak. Names are lowercase letters, digits and `-`, up to 64
  characters, refused rather than silently replaced. Two round-table behaviours change with it: a
  speaker is handed **the whole conversation so far** instead of only the previous reply, and a seat
  that uses tools before answering contributes its real answer.
- **Sessions that survived a restart are listed where they can be stopped** (#1478, #1479): a new
  Settings section shows every terminal still running from an earlier server, **across all
  directories** — where it runs, what it is, how long it has been idle, and whether ending it loses
  anything. **Stop** ends that one session; a conversation with a transcript resumes afterwards.
  Before this the process was still running and no screen admitted it.
- **Unused sessions are ended at the next start** (#1467, #1486): `sessionIdleReapDays` (default 7,
  `0` disables, 0–365) bounds how long a terminal may sit with nobody attached and no output. Rows the
  sweep will take are marked **ends at next start**, so it is visible in the list it acts on. The
  change is also a decomposition: one predicate had been answering three different questions —
  "may this be reaped", "is this resumable", "should this be listed" — and separating them is what
  made the sweep safe to add.
- **A busy cell no longer starves the pty it is reading** (#1506, #1508): `growOutputTail` appends by
  concatenation (which V8 keeps as a rope, so O(chunk)) and pays for the exact bound only once per
  `TAIL_SLACK`-worth of output; the two readers — the reattach replay and the phone's headless screen
  fallback — cut it back themselves. `TAIL_SLACK` is 1.25 rather than 2 because an unflattened rope
  costs several times its character count, measured per session at 1.00 MB before, 2.54 MB at 1.25 and
  6.45 MB at 2. Draining the pty at full speed multiplies the reads it produces, so output is also
  batched into frames (8 ms, sent at once when idle so a keystroke echo never waits, capped at
  256 KiB, and not queued at all while no browser is attached): about 8000 frames became about 35 for
  the same bytes, with the same content in the same order and an identical replay on reattach.
- **A killed tmux client no longer takes its session with it** (#1496, #1504): losing the client and
  the program finishing are two different events, and only one of them means the session is over.
  Under tmux the pty this app holds is a *client*, so a client killed from outside used to be read as
  an exit and tore down a session that was still working.
- **Claude's turn boundary is read from `stop_reason`, not inferred** (#1487, #1494): whether a turn
  has ended now comes from what Claude reports, so a cell's working state agrees with the agent
  instead of with a guess over its output.
- **A model id may carry Claude Code's `[1m]` extended-context suffix** (#1503, #1505):
  `claude-opus-4-5[1m]` in a provider config is accepted instead of rejected as malformed. The
  provider-id and model-id rules are deliberately asymmetric — only the model id takes the suffix —
  and a spec pins that asymmetry.
- **Tool-call history costs less to keep** (#1507, #1509): the per-session history was re-serialised
  in full and written to disk on **every** tool call, twice (PreToolUse and PostToolUse) — 3.8 ms of
  blocked event loop for a 3.4 MB list, plus those megabytes on their way to disk. Saves landing in
  one 50 ms window now share a write: for 100 tool calls (200 saves) that is 3 writes when tools
  return instantly, 12 at 5 ms, and still only 101 at 200 ms. One session's writes are also
  serialised, closing a pre-existing hole where two `writeFile` calls truncating the same path
  concurrently could leave a file that was neither version, and at most one write ever waits behind
  the running one — chaining per save would have queued writes that all put the same bytes on disk.
- **A record with a pending completion bell is now visible in the board** (#1491): the collection
  view's Kanban cards accent (red for urgent, amber for a nudge) when a completion watcher has an
  open bell for that record. The publishing half already ran — `collectionWatchers` writes into the
  shared notifier file, and MulmoTerminal's bell has shown those entries for some time — but the
  binding the plugin asks for the per-record severities returned an empty map, so nothing in the
  board reflected it. It now reads the live bell, which means a bell **MulmoClaude** published
  accents the same card here. Read-only: the one-bell-per-record rule stays where it was enforced,
  on the shared `legacyId` server-side.
- **Custom views catch up to MulmoClaude's host surface** (#1490): a collection's custom view can
  now read its translations, resolve a stored image, and press a declared mutate action — the three
  things core's own authoring docs (which MulmoTerminal serves to the agent through
  `manageCollection`'s `schemaDocs`) already told view authors it could.
  `GET …/view-i18n` returns the active locale's dict, and the iframe bootstrap gained the
  `__MC_VIEW.dict` / `__MC_VIEW.t(key, named)` half of the bridge it had been missing entirely — an
  i18n-declaring view used to render raw keys, with nothing reporting a problem. `GET
  …/view-data/image` turns an image field's stored path into a downscaled `data:` thumbnail, which
  is how a desktop view shows a picture at all (the sandboxed iframe cannot put its token on an
  `<img>`); the authorization rule is the record scan itself, so only a **current** value of an
  image field resolves and never an arbitrary workspace file. `POST
  …/view-data/actions/:actionId` lets a write-capable view press a declared **mutate** action
  instead of hand-rolling the same transition as a raw write — mutate only, so a view token still
  cannot start LLM work. All three run the shared `@mulmoclaude/core` engines, and the two scoped
  ones sit behind per-minute budgets with images in a roomier bucket than actions.
- **Remote-host collection and feed records go through the store seam** (#1488, #1495): the phone's
  path read them directly, so the two hosts could disagree about the same record.
- **REST item writes are checked against the schema before anything is written** (#1489, #1497):
  create and update are gated rather than validated after the fact.
- **Windows CI** (#1481, #1482, #1484, #1485): `worktree-pr.spec` no longer spawns the real `gh` and
  time out, and two rooms tests that depended on POSIX permission semantics are skipped there. Both
  were about the tests, not the app.

## mulmoterminal@4.6.0 — 2026-08-06

> **Setup guide:** [Cells that talk to each other, and a history that knows whose it is](https://receptron.github.io/mulmoterminal/guide/en/v4.6.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.6.0.html))

Two cells can now hold a conversation **without you pressing anything between the turns**. Round
table generalises Cross-terminal talk — one human-pressed round trip since #550 — into a ring of up
to five seats running for a set number of turns, and it does so without giving the agents a single
new capability: no MCP tool, no room, no way for an agent to start a conversation or to discover
that another cell exists. A human picks the seats; the browser's runner reads one cell's answer and
types it into the next.

The rest of the release is about **the other three agents catching up with Claude**. The launcher's
resume list was Claude's transcript directory whatever the Agent Picker said, so a Codex, Grok or
Antigravity conversation started outside a grid cell was unreachable from any screen. And the two
header badges — the model with its context percentage, and what the conversation has spent — only
ever appeared on a Claude cell. Both now answer for the agent you actually picked.

### Added

- **Round table — the cells talk to each other, for a set number of turns** ([#1458](https://github.com/receptron/mulmoterminal/pull/1458), refs [#1456](https://github.com/receptron/mulmoterminal/issues/1456) and [#1454](https://github.com/receptron/mulmoterminal/issues/1454)).
  Open a cell's handoff menu, tick the cells that should take a seat, choose a turn budget, press
  start. From then on each agent's answer is carried to the next seat as the next prompt, around the
  ring, until something stops it.

  **No new agent capability, and zero MCP tools.** The runner already does both of the things it
  would otherwise have handed the agents — it *reads* another cell's last turn (`fetchLastTurn`) and
  it *types into* a cell and submits (`pasteAndSubmit`) — so the runner does it on their behalf and
  each agent just talks in its own terminal as always. Two of the three worries raised on #1456
  therefore disappear rather than being mitigated: an agent cannot start a conversation because it
  has no tool for it, and cannot find a partner because it cannot see other cells at all.

  The seat picker is **the only admission control**: at most five seats, and a turn budget of 4, 6,
  10 or 20 (default 6). One turn is one real agent turn, so that number is a runaway guard and a
  wallet setting at the same time. The ring stops on **agreement** (a reply containing the line
  `ROUND-TABLE-DONE`, matched whole-line so that *discussing* the marker does not end the
  conversation), on the budget, on a seat not answering in time, on you pressing stop, on the cell's
  session being swapped, and on a failed send. Closing the cell stops it too.

  One trap is worth recording, because getting it backwards silently corrupts the ring: the framing
  text ("your turn", "write the marker if you agree") is always a **prefix**. Replies are correlated
  to sends by the *last* 160 characters of what was sent — the opening is identical every round — so
  appending the framing would make every round's tail identical, match the *previous* round's
  prompt, and read a reply that has not arrived yet as the answer. A spec pins the failure.

  This is v1, and the runner lives in the browser: closing the tab ends the ring. No room store, no
  HTTP API, no MCP tools, no human or shell seats, no persisted minutes — [#1456](https://github.com/receptron/mulmoterminal/issues/1456) stays open for those.

- **The launcher's resume list is the picked agent's own history** ([#1449](https://github.com/receptron/mulmoterminal/pull/1449), closes [#1417](https://github.com/receptron/mulmoterminal/issues/1417)).
  "OR RESUME HERE" read `~/.claude/projects` whatever the Agent Picker said, so choosing Codex,
  Antigravity or Grok still offered *Claude's* conversations — and clicking one connected that
  agent's endpoint to a key that only ever named a Claude transcript. Meanwhile every real codex /
  agy / grok conversation started outside a grid cell was unreachable from the UI.

  The list is now a function of the agent: one route per agent (`/api/sessions`,
  `/api/codex/sessions`, `/api/antigravity/sessions`, and the new `/api/grok/sessions`), chosen from
  a `Record<TerminalAgent, …>` so a fifth agent is a type error rather than a picker option that
  silently lists Claude's history. Switching the picker replaces the list, the heading names the
  agent when it is not Claude, the resume carries the agent so the cell connects the endpoint that
  wrote the conversation, and Shell shows no list at all. A custom agent runs Claude Code, so it
  gets Claude's.

  The `/api/codex/sessions` and `/api/antigravity/sessions` routes existed since #1096 / #1218 with
  **no caller** — they were built for the single view's sidebar, which #1201 / #1202 removed. This
  is the call site they were kept for. `/api/grok/sessions` is new and is the cheapest of the four:
  `~/.grok/sessions` is partitioned by working directory, so a per-project listing is one directory
  read, with `summary.json` supplying the title and the last-*active* time (not `updated_at`, which
  grok bumps hours later when it generates a title, and which would sort a dead conversation above a
  live one).

  All three foreign lists now also carry `attached`, the field that stops a row being opened twice.
  For codex and antigravity it takes the conversation log read backwards: a conversation started
  from a grid cell is held under a session key MulmoTerminal minted, so asking about the
  conversation id alone would report it free while it is live in another cell — and resuming it
  would start a second agent process on it. grok needs no log for this, because MulmoTerminal mints
  its session id: the key and the conversation id are the same string, so the row's own id answers
  the question.

- **Every agent's cell says which model it is running and how full its context is** ([#1466](https://github.com/receptron/mulmoterminal/pull/1466), closes [#1465](https://github.com/receptron/mulmoterminal/issues/1465)).
  The two badges on the first line of a cell header — `Opus · ctx 35%` and `⇡427k ⇣1.8k` — appeared
  on Claude cells alone. This was never a UI decision: `modelBadge.ts` has always been
  agent-agnostic, and the badges hide themselves when there is nothing to show. The cause was that
  `readSessionSummary`, behind `GET /api/session/:id`, read only Claude Code's transcript format, so
  the other three agents got `{ model: null }` and zeroes.

  The route now picks a reader from `?agent=`. **Claude's path is untouched** — no parameter means
  claude, and those two fields still come out of the summary fold the route already ran. Each agent
  answers only from what its own log actually records: Codex reports `gpt-5.5 · ctx 33%` from
  `token_count` events, with the window taken from codex's own `model_context_window` rather than
  the client's per-model table, which has been wrong (#985). When no tokens have been counted at
  all, the model name is shown without `ctx 0%` — the absence of a reading is not a measurement of
  an empty context.

- **An Antigravity cell reads its real model, context and token usage** ([#1469](https://github.com/receptron/mulmoterminal/pull/1469)).
  #1466 gave agy the fixed label `antigravity`, on the reading that its logs record neither a model
  id nor tokens. Measured against the data, that was wrong on all three counts. agy writes the model
  it is on at the start of **every** conversation (50 of 50 transcripts, always at step 0), which
  makes it a fact about *that conversation* — unlike `settings.json`, which is global and current.
  So the badge reads `Gemini 3.6 Flash` from the transcript's head, `ctx 78%` against agy's measured
  256,000-token window, and `⇡ ⇣` beside it.

  There is no schema for any of it, so every layer is built to show **nothing rather than something
  wrong**: the parser walks only the requested path and stops without resynchronising at bytes it
  does not understand, and the accounting layer discards the *whole* answer when a window is outside
  1 KB–100 M, when `used` exceeds the window, when a count passes a billion, or when a leaf is
  missing — a partial sum is not a small number, it is a wrong one. The two badges are independent,
  so an unreadable accounting still leaves the model name. If agy renumbers its fields, the cell
  falls back to the model name alone; it will not print a wrong percentage.

- **A Grok cell shows how full its context is, and what it has spent** ([#1471](https://github.com/receptron/mulmoterminal/pull/1471), closes [#1470](https://github.com/receptron/mulmoterminal/issues/1470)).
  #1466 left grok with the model alone, on the finding that its conversation directory holds no
  token accounting. That was true of the two files it read (`summary.json`, `events.jsonl`) and
  false of the directory. grok writes `signals.json` — rewritten whole each turn, carrying the
  current context, the model's real window (500,000 for grok-4.5) and the model — plus one
  `turn_completed` record per turn in `updates.jsonl` with that turn's tokens. So a Grok cell now
  reads `Grok · ctx 33%` with the `⇡ ⇣` badge beside it, and like codex it never consults the
  client's window table.

  The per-turn usage is summed rather than tailed — it rises and falls per turn, so only the whole
  file answers — which stays affordable because the fold from #1377 charges a later poll only for
  the bytes the last turn appended. Neither grok nor antigravity drives activity flags, so their
  badges refresh on the once-a-minute timer instead of at turn end; without it, the first reading a
  cell took would be the only one it ever showed.

- **A conversation left running with nobody attached says so, and can be stopped from the launcher** ([#1474](https://github.com/receptron/mulmoterminal/pull/1474), part of [#1467](https://github.com/receptron/mulmoterminal/issues/1467)).
  The `or resume here` rows already answered "is anyone holding this" via `tmux list-clients` —
  which reports **only** sessions that have a client, so the sessions that actually accumulate,
  running with nobody attached after a server restart, were structurally invisible to it. One
  `tmux list-sessions` per list was what was missing. Such rows are now marked, and only they get a
  **stop** button: a row marked `● open` belongs to the terminal holding it, and ending it from
  another cell's launch form would pull a session out from under a tab you cannot see from here.

  It asks before stopping, because the in-flight turn is lost. The conversation is not — the
  transcript stays and the row can be resumed afterwards. What is stopped is the *session key*
  MulmoTerminal minted, not the row's conversation id; for codex and agy those differ, and killing
  the wrong one would report success having killed nothing.

  **[#1467](https://github.com/receptron/mulmoterminal/issues/1467) stays open.** It asks for
  automatic cleanup, and this is the manual half. The list is per directory and per agent, so it
  does not reach a project you no longer open — which is where the reporter's sessions are. Measured
  on one machine with 21 surviving sessions: 12 attached, **5 unattached with claude still running**
  and idle 10–11 hours, 4 unattached with no transcript, and 0 where claude had exited. So what
  accumulates is live agent processes nobody is attached to, and the issue's own proposal
  (`cleanup-orphans` at boot) would reap 4 of those 21 — none of them the 5.

### Changed

- **Four `jscpd/duplicate-code` alerts closed by extracting shared helpers** ([#1473](https://github.com/receptron/mulmoterminal/pull/1473), refs [#1472](https://github.com/receptron/mulmoterminal/issues/1472); follow-up comment in [#1475](https://github.com/receptron/mulmoterminal/pull/1475)).
  Behaviour is unchanged. All four alerts had the same cause — something added later copied the
  same-shaped code next to it, `icon` from `sound` and grok from antigravity — and the real bug is
  the drift where only the copy gets fixed, which is exactly how #1441 happened. So the copies were
  merged into shared helpers (`resolveFileWithinDir`, `liveSessionFacts` / `resolveResumableSession`,
  `handleDirectoryMcpAgentConnection`, `startDirectoryMcpPty`) rather than deleted, making it
  impossible to fix one side alone.

- **`@mulmoclaude/core` 2.1.0 and `@mulmoclaude/markdown-plugin` 2.3.0** ([#1477](https://github.com/receptron/mulmoterminal/pull/1477)).
  Dependency bump only, no source changes. It also removed a second copy of `core`: the other
  plugins declare `^2.0.0` / `^2.0.1` and yarn 1 does not dedupe those onto a newer resolution, so
  2.0.1 was being installed beside 2.1.0.

## mulmoterminal@4.5.1 — 2026-08-05

> **Setup guide:** [A backend with no models says so](https://receptron.github.io/mulmoterminal/guide/en/v4.5.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.5.1.html))

A fix release for two things that looked, from the outside, like the app simply not responding: a
backend you could see but not select, and a button that did nothing at all.

### Fixed

- **A provider with no models is explained rather than drawn as a row you cannot click** ([#1461](https://github.com/receptron/mulmoterminal/pull/1461), closes [#1432](https://github.com/receptron/mulmoterminal/issues/1432)).
  A custom backend appeared in the launch form's MODEL dropdown and could not be selected by a click
  or with the arrow keys. It was never an option: a provider whose `models` is empty rendered as
  `<optgroup label="DeepSeek"></optgroup>` — a group header with nothing under it, which a browser
  draws as a shaded row that the mouse and the keyboard both skip.

  Two silent paths lead there, and the report hit at least one. The measured presets are
  **OpenRouter's alone** — they are matched by the provider's `id`, so a backend registered as
  `deepseek`, `moonshot` or a company gateway starts with no models and must list its own. And a
  malformed `models` entry (`[{"id": "…"}]`, a value with a space, a `models` that is not an array)
  was dropped by the config schema **without a word**, so the file listed models while the UI had
  none.

  The picker now offers only backends that are reachable **and** have a model to pick; the rest are
  named. The link beside the MODEL label reads **Needs attention**, and the panel behind it carries
  the sentence — `provider 'deepseek' has no models to pick — list its model ids under "models" in
  ~/.mulmoterminal/config.json (only 'openrouter' has built-in presets)`. Settings' **Models and
  backends** marks such a backend **not in the picker** instead of `ready`, and the server names
  every model id it dropped, on the terminal it was started from.

  The `mulmoterminal-model` skill and both providers guides said the opposite — *"do not write a
  `models` array, registering the provider is enough"* — which is true only under the id
  `openrouter`, and is what produced the broken entry. Corrected in all three.

- **`Choose a folder…` works on Linux and WSL2 without zenity** ([#1463](https://github.com/receptron/mulmoterminal/pull/1463), closes [#1447](https://github.com/receptron/mulmoterminal/issues/1447)).
  Without `zenity` installed the button did nothing at all — no dialog, no message. Two faults, both
  fixed: the server spawned `zenity` unconditionally on anything that was not macOS or Windows, and
  all three call sites in the UI discarded the resulting 500.

  The picker now tries what the host actually has: macOS `osascript`, Windows PowerShell, **WSL2 the
  Windows dialog over interop** (`powershell.exe`, with the returned path converted by `wslpath` —
  nothing to install), and a Linux desktop `zenity` → `kdialog` → `qarma` → `yad`. When none exists
  the UI **says so** rather than appearing broken, and `init` reports on Linux which dialog this host
  has. `POST /api/open-dir` carried the same swallowed-failure bug and was fixed with it.

- **The launch form's controls have a width again** ([#1460](https://github.com/receptron/mulmoterminal/pull/1460), after [#1455](https://github.com/receptron/mulmoterminal/pull/1455)).
  Every row of the form was capped at 360px, so a wide cell drew a narrow centred column — 25
  directory chips wrapped into 20 rows inside 360px while the cell was 1535px wide. #1455 removed the
  cap, which fixed the chips and stretched everything else: at a 1535px cell a checkbox sat most of a
  screen from its label. The two are now separate — **chips take the whole cell** (they tile, so
  width buys rows back), **every other control shares one 560px cap**, and the agent picker keeps its
  own content width.

- **Four path-dependent tests that failed only on Windows** ([#1462](https://github.com/receptron/mulmoterminal/pull/1462)).
  `Windows (daily)` had been red on main across both Node 22.x and 24.x while lint, typecheck and
  build were green. All four expected path shapes Windows does not produce — a `path.join`ed
  candidate that is a `/`-separated constant, a drive-less absolute path that `path.resolve` completes
  with the current drive, and a temp dir resolved by the JS `realpathSync` where production uses
  `.native` (which is what expands an 8.3 short name). Windows does not run on `pull_request`, which
  is how they reached main green on macOS.

### Documentation

- **The 4.5.0 setup guide covers the whole release** ([#1451](https://github.com/receptron/mulmoterminal/pull/1451)).
  It had shipped covering `repo.json` only; it now documents `worktreeEnv`, Grok and `customAgents`,
  and the twelve settings that gained controls — each with a screenshot taken against a running
  server.
- **Release pages have their own `nav_order` range** ([#1452](https://github.com/receptron/mulmoterminal/pull/1452), [#1453](https://github.com/receptron/mulmoterminal/pull/1453)).
  The sidebar read *4.5.0 → glossary → 4.4.0*: the version pages had grown into the numbers the
  reference pages occupy, and just-the-docs breaks a tie by title. The reference guide now keeps
  **1–999** and release pages start at **1001**, newest first, so the two ranges cannot meet again.

## mulmoterminal@4.5.0 — 2026-08-05

> **Setup guide:** [repo.json, a port per worktree, Grok, and settings you can reach](https://receptron.github.io/mulmoterminal/guide/en/v4.5.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.5.0.html))

A repository can now **say what it is**, and MulmoTerminal listens. `repo.json` is a small open
metadata file at a repository's root — name, description, icon, colour — that any tool displaying
repositories can read, not a file this app invented for itself. A project ships one and its cell
carries its own mark and palette everywhere it appears.

The gap it fills is measurable. Across 157 git repositories on one machine, **5 had a web app
manifest and 26 had any icon at all** — every one of them a web project. The other 131, the ML
repos and CLI tools and libraries you actually open in a terminal, had nowhere to put this.
Those 131 are what the format is for.

Also in this release: each git worktree can be handed **its own dev-server port and database name**,
**Grok** joins the Agent Picker as a first-class agent, and the settings that could only be reached
by hand-editing JSON now have controls.

### Added

- **`repo.json` — an open repository metadata file** ([#1440](https://github.com/receptron/mulmoterminal/pull/1440) spec, [#1445](https://github.com/receptron/mulmoterminal/pull/1445) implementation, closes [#1438](https://github.com/receptron/mulmoterminal/issues/1438) and [#1442](https://github.com/receptron/mulmoterminal/issues/1442)).
  Four lines give a project a named, coloured, icon-bearing cell:

  ```json
  { "name": "diffusion-lab", "icon": "docs/logo.png", "color": "#7c3aed" }
  ```

  **One colour becomes seven.** The header takes it exactly; the badge, border, status dot, buttons
  and cell body are derived from its hue; the header text is derived for contrast and is never
  declared, so it stays readable whatever colour a project picks. The derivation is measured, not
  invented — against eleven hand-tuned palettes it lands at a **median ΔE76 of 1.9, worst case 2.5**,
  and one derived value came out byte-identical to the hand-picked one. The measurement's finding
  was that no single rule fits every role: the badge sits *relative* to the brand colour while the
  surfaces sit at *absolute* lightness, and using either rule alone drifts by ΔE 15–20 at one end of
  the hue wheel.

  Three layers, general to specific — `repo.json` → `.mulmoterminal.json` →
  `.mulmoterminal.local.json` — each replacing whatever keys the one below it set. Anything this app
  understands that the open format doesn't goes under `extensions.mulmoterminal`.

  The [specification](https://receptron.github.io/mulmoterminal/repo-json.html) is written to be
  implemented by anyone. Its rules are the interesting part: paths resolve against the repository
  (not a web root, which is what makes every other format web-only), a consumer keeps looking until
  an icon *resolves* rather than stopping at the first that exists, and text colour is derived
  rather than declared so two conforming tools reach the same answer.

- **A project's own favicon is picked up with no configuration** ([#1429](https://github.com/receptron/mulmoterminal/pull/1429), closes [#1428](https://github.com/receptron/mulmoterminal/issues/1428)).
  A directory that names no icon shows the one its repository already ships: `public/favicon.svg`,
  `apple-touch-icon.png`, `favicon.png`, `favicon.ico`, then a web manifest's largest non-maskable
  icon. Ordered by how the image survives being drawn at 14px rather than by how common it is, and
  `docs/logo.png` is deliberately *not* searched — a "logo" is as often a wide README banner as an
  icon. On by default; Settings → **Directory appearance** turns it off, or `"icon": false` does for
  one project.

- **An image icon on every cell** ([#1427](https://github.com/receptron/mulmoterminal/pull/1427), closes [#1421](https://github.com/receptron/mulmoterminal/issues/1421)).
  The mark appears at the **left edge** of the cell header — the browser-tab position — and on the
  cockpit roster, the filmstrip thumbnails and the launcher's directory chips. PNG, JPEG, **animated
  GIF** (it plays), WebP, AVIF, SVG, ICO and BMP; a path inside the directory, an `http(s)` URL or a
  `data:` image. A file is served through a route that types the response from our own extension map
  and sets `nosniff` + `Content-Security-Policy: sandbox`, so allowing SVG costs nothing.

- **`.mulmoterminal.local.json` — per-checkout overrides** ([#1431](https://github.com/receptron/mulmoterminal/pull/1431), closes [#1430](https://github.com/receptron/mulmoterminal/issues/1430)).
  Several clones of one repository share a project config and differ only in the colour that tells
  them apart in the grid. The local file replaces whatever top-level keys it names; the shared file
  keeps everything else. Both trigger the live reload, and Settings names both files and lists which
  keys the local one took over — because with more than one file, "which won" is the question.

- **A dev-server port and database name per worktree** ([#1435](https://github.com/receptron/mulmoterminal/pull/1435), closes [#1367](https://github.com/receptron/mulmoterminal/issues/1367)).
  Declare a variable once and each worktree gets its own value, so two `yarn dev` stop fighting over
  port 3000.

- **Grok as a fourth first-class agent** ([#1441](https://github.com/receptron/mulmoterminal/pull/1441)), beside Claude, Codex and Antigravity in the Agent Picker.

- **The Agent Picker holds agents you configure** ([#1411](https://github.com/receptron/mulmoterminal/pull/1411)).
  A `customAgents` entry is your own command line for starting Claude Code — a wrapper, a pinned
  binary, `ollama launch claude --model … --` — and Claude Code's own arguments are appended to it,
  so the session still resumes and still reports cost.

- **Settings reaches the keys that needed hand-edited JSON** ([#1412](https://github.com/receptron/mulmoterminal/pull/1412), [#1416](https://github.com/receptron/mulmoterminal/pull/1416), closes [#1401](https://github.com/receptron/mulmoterminal/issues/1401)).
  An inventory found nine keys no skill documented and twelve with no control anywhere. A test now
  fails when a new global setting is added without saying where a user can set it.

### Changed

- **This repository ships its own `repo.json` and `favicon.svg`** ([#1448](https://github.com/receptron/mulmoterminal/pull/1448)). The favicon existed only as an inline `data:` SVG in `index.html`; it is now a file the metadata can point at.
- **`.mulmoterminal.json` is committed rather than gitignored, and worktree inheritance writes `.mulmoterminal.local.json`** ([#1437](https://github.com/receptron/mulmoterminal/pull/1437), closes [#1436](https://github.com/receptron/mulmoterminal/issues/1436)). Committing the shared file used to switch worktree tinting off silently, because the check asked about the file it was *not* writing. A repository set up the old way still works — the shared file remains a fallback.
- **A launcher chip runs its command line verbatim** ([#1409](https://github.com/receptron/mulmoterminal/pull/1409)). The parser that recognised `claude` or `codex` in a chip's command and rewrote it is gone. A chip that silently ran something other than what it said is what made chips and the Agent Picker impossible to tell apart.
- **`useSessions` lost the last of the sidebar** ([#1420](https://github.com/receptron/mulmoterminal/pull/1420)) — 231 lines to 70.
- **Plugin bumps**: `@mulmoclaude/markdown-plugin` 2.1.0 then 2.2.0, `html-plugin` 2.1.0 ([#1434](https://github.com/receptron/mulmoterminal/pull/1434), [#1444](https://github.com/receptron/mulmoterminal/pull/1444)); Antigravity agent updates ([#1446](https://github.com/receptron/mulmoterminal/pull/1446)).

### Fixed

- **A gentle trackpad scroll moved nothing** ([#1414](https://github.com/receptron/mulmoterminal/pull/1414), closes [#1200](https://github.com/receptron/mulmoterminal/issues/1200)). Sub-line deltas were dropped instead of accumulated.
- **Codex conversations survive a restart** ([#1424](https://github.com/receptron/mulmoterminal/pull/1424), closes [#1418](https://github.com/receptron/mulmoterminal/issues/1418)). The rollout id lived in memory only, so a server restart plus a lost tmux session meant the conversation could not be resumed.
- **The workspace's "all tools" check counts the agent** ([#1425](https://github.com/receptron/mulmoterminal/pull/1425), closes [#1423](https://github.com/receptron/mulmoterminal/issues/1423)).
- **Antigravity's shared MCP config is not rewritten on a tmux reattach** ([#1446](https://github.com/receptron/mulmoterminal/pull/1446)).

### Docs

- **The `repo.json` specification** ([#1440](https://github.com/receptron/mulmoterminal/pull/1440)) — published at [receptron.github.io/mulmoterminal/repo-json.html](https://receptron.github.io/mulmoterminal/repo-json.html).
- **Worktrees and header customization became their own pages** ([#1433](https://github.com/receptron/mulmoterminal/pull/1433)), the latter a screenshot-led beginner's guide.
- **Antigravity needs Canvas registration in the workspace too** ([#1439](https://github.com/receptron/mulmoterminal/pull/1439)) — plus three places that said the opposite.
- **The workspace rules brought in line with 4.3.0 and 4.4.0** ([#1408](https://github.com/receptron/mulmoterminal/pull/1408)); the path menu screenshotted ([#1413](https://github.com/receptron/mulmoterminal/pull/1413), [#1415](https://github.com/receptron/mulmoterminal/pull/1415)); `facts.json`'s `$schema` made to resolve ([#1407](https://github.com/receptron/mulmoterminal/pull/1407)).

## mulmoterminal@4.4.0 — 2026-08-04

> **Setup guide:** [Every cell keeps its own pane, and the Canvas opens a file on its own](https://receptron.github.io/mulmoterminal/guide/en/v4.4.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.4.0.html))

The largest release since 4.0.0, and it pulls in two directions at once. The **right pane became
per-cell** — walking the zoom now shows what *that* terminal had open — and the **Canvas learned to
open a file on its own**, so reading a document no longer means asking an agent to show it to you.
Underneath, the five places that re-read an entire transcript on every request now **resume a fold
instead**: a 2.1 GB project's session list went from 8.7 s to 1 ms, and the numbers below are all
measured against real transcripts on this machine, not estimated.

It also restores something that had been quietly missing the whole time: **your claude.ai connectors
and your own MCP servers work in the workspace cell and the single view**, which is where they were
most expected and least available.

### Added

- **Every cell keeps its own right pane** ([#1397](https://github.com/receptron/mulmoterminal/pull/1397), closes [#1378](https://github.com/receptron/mulmoterminal/issues/1378)).
  The pane already knew everything about a cell except whether to be there. *Which* file the tree had
  open and which directories were expanded were per-cell; the canvas is read per session; but "is a
  pane open, and which one" was **one value for the whole grid**. Opening the canvas on one terminal
  opened it on the next, and closing it there closed it on the first.

  Each cell now answers for itself. Walking the zoom shows that cell's pane — files, canvas, tools or
  nothing. A cell that never asked for one arrives with none, and closing is an answer too, so it
  stays closed. A pane can be asked for on a **tiled** cell, which is where the issue starts: the
  canvas cannot open with nothing enlarged, so the press records what that terminal should have and
  enlarging it opens it. A reload restores by **session** rather than by cell id — a uid is a
  different number next time — capped at 40, LRU. Width and the full-width takeover stay shared.

- **Open a document, an HTML page or a MulmoScript in the Canvas without an agent** ([#1380](https://github.com/receptron/mulmoterminal/pull/1380), [#1388](https://github.com/receptron/mulmoterminal/pull/1388), refs [#1374](https://github.com/receptron/mulmoterminal/issues/1374)).
  The Canvas draws a session's **tool results**, so looking at a file already sitting on disk meant
  asking an agent to present it. The Files pane's toolbar now has a Canvas button: press it and a
  synthetic card is written through **the same route the agent's own tool posts to**. The card is
  therefore stored, survives a reload, and folds together with the agent's card for the same file —
  no reconciliation code and no new server route.

  Markdown and HTML shipped first; MulmoScript stories followed, and they broke both assumptions the
  first two were built on. The other tools take an absolute path and the View self-fetches; the story
  tool **refuses** an absolute path and the card carries the **parsed script**. So its gate asks a
  different question — *is this file in the workspace's story directory?* — rather than *can you
  render this file?* The eligibility check is delegated to the plugins' own gates rather than a
  home-grown extension test, which is what rejects `artifacts/documents/../../secrets.md`.

  Two bugs here were caught only by opening a real browser, having passed lint, typecheck and 7,822
  tests: the Files pane's rows are **cell-cwd relative** while the plugin's file layer is rooted at
  the **workspace**, so a card was written, the pane opened, nothing rendered and nothing failed; and
  the enable/disable gate existed in two places, so fixing the button left the panel still saying
  "Canvas is not enabled for this session" on top of a perfectly good card.

- **A drawing on the tiled grid reveals itself, and a single terminal can enlarge** ([#1371](https://github.com/receptron/mulmoterminal/pull/1371)).
  An agent calling `presentDocument` / `presentChart` **is** its answer to what was asked. On the
  tiled grid that answer left no trace but a count on a chip, because the Canvas pane exists only
  beside an enlarged cell. Now the drawing cell enlarges itself and the Canvas opens beside it,
  through the same `openCanvasFor` the unread-canvas chip uses. Nothing happens while a full-screen
  overlay is up: the user is reading something else, and rearranging the grid behind them would greet
  them with a zoom they never asked for.

  Building it surfaced that [#374](https://github.com/receptron/mulmoterminal/issues/374)'s rule —
  refuse to zoom with fewer than two running cells — had to go, and it is worth saying why, because
  the rule still reads as sound. Zooming is "one big, the rest as a filmstrip", so with nothing to
  switch to it trades a working layout for an empty one. What it missed is that the zoomed row is
  **also the only place the Canvas / Tools / Files panes exist**. On a one-terminal grid it did not
  merely decline a layout; it locked those panes away, so the chip did nothing when clicked and a
  drawing had nowhere to go — with no error on either side. The reasoning is written down in three
  places rather than left to be re-derived.

- **One work comment per issue, edited as the work moves** ([#1376](https://github.com/receptron/mulmoterminal/pull/1376), refs [#1369](https://github.com/receptron/mulmoterminal/issues/1369)).
  `issueWorkComments` (still **off by default**, still global) said two things and then went quiet —
  *work started*, and *it merged* — each as a new comment, with silence in between. A clone now keeps
  **one** comment per issue and edits it as the work moves through three milestones: started, PR
  opened, merged.

  **CI is deliberately absent**: it is on the PR already, and it flaps, and an issue reporting every
  turn stops being readable. Times are **UTC** and they are the point — a claim posted three weeks
  ago and never updated reads differently from one that moved this morning. The comment says it came
  from MulmoTerminal, because these land on issues other people filed. Editing sends **no
  notification**, on purpose: the first line is news, the rest is status.

- **The work comment now says why it could not be written** ([#1403](https://github.com/receptron/mulmoterminal/pull/1403)).
  It used to fail silently whichever way it failed — a `gh` logged in without write access did
  nothing, forever, indistinguishable from leaving the setting off. Three layers were dropping the
  cause: `ranOk` discarded the CLI's stderr, `ensureWorkComment` collapsed everything into one
  `gh-failed`, and the client's `postWorkComment` swallowed the response in a bare `catch {}`.

  The stderr is now classified into `cli-missing` / `auth` / `permission` / `unknown` — on the **HTTP
  status, not the English**, since the three spellings agree on nothing else — warned once per (repo,
  cause) in the server log, and shown in the cell header as a dismissible `issue not updated — …`
  notice naming the fix. The work itself is unaffected, exactly as before: the comment is skipped and
  the next milestone retries. A 404 is deliberately **not** treated as `permission`, because the
  issue was read successfully moments earlier, so naming the wrong fix seemed worse than naming none.

- **The cell header's path is a dropdown on row 2, and six permanent icons are gone** ([#1382](https://github.com/receptron/mulmoterminal/pull/1382)).
  The two header rows are now organised by **scope** rather than by the "info or action" split they
  claimed: row 1 is what you compare across nine cells at once, row 2 is what you read or do about
  the one in front of you. The comment in `TerminalCell.vue` asserted the old rule; the code broke it
  in both directions.

  The path moved to row 2 and became a menu — reveal in the file manager, browse files in the app,
  new terminal here, then repository / issues / pull requests when a GitHub URL resolves. `reveal`,
  `files`, `terminal` and `gh` left `DEFAULT_BUTTONS`, and the GitHub SVG button left the header:
  each was "do something to this directory", which is what the path itself now expresses — `reveal`
  was byte-for-byte the same action as clicking the path. `pick-file` stays (it types into the
  prompt, it does not go anywhere) and so does `pr` (it hides itself when there is no PR). If you
  configure `buttons` yourself you are unaffected.

  **The GitHub menu did not go away — it moved.** That icon opened a menu of its own with three
  items, and the same three sit below the separator in the path menu, with the same destinations and
  the same `githubUrl` gate: **Repository**, **Issues**, **Pull requests**. Worth stating outright,
  because the first person to go looking for that icon and conclude the feature had been deleted was
  the maintainer. **The path menu itself is fixed** — its contents are not configurable, and nothing
  needs restoring to get those three back. A `gh` button in your own `buttons` list still works
  exactly as before if you want one as a permanent icon; you then have it in both places. The
  [setup guide](https://receptron.github.io/mulmoterminal/guide/en/v4.4.0.html#header-icons) now
  shows the open menu ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.4.0.html#header-icons)).

### Changed

- **A session started in the workspace is badged `WORKSPACE`, not by its folder name** ([#1389](https://github.com/receptron/mulmoterminal/pull/1389)).
  The launcher's chip for that directory says `WORKSPACE`; starting a session from it produced a cell
  badged with the `name` out of that folder's `.mulmoterminal.json` — so one directory wore two names
  across a single click. The badge keeps the directory's **colours** and only the wording is
  role-based, and the configured name moves to the hover tip. It renders even when the directory has
  no `name` at all: the role does not come from the config, so the one cell that most needs
  identifying must not be the one with no badge.

  `defaultCwd` is bound once in `gridCellProps()` rather than threaded per cell type. "Remember to
  pass it" is the design that produced the same omission three times already —
  [#902](https://github.com/receptron/mulmoterminal/pull/902) (theme/font),
  [#914](https://github.com/receptron/mulmoterminal/pull/914) (the name badge) and
  [#1006](https://github.com/receptron/mulmoterminal/pull/1006) (the six chrome colours).

- **A directory's Canvas tool groups stand down for a session that already has every tool.**
  Fallout from the fix above, handled rather than left: with the isolating flag gone, a directory
  that registered per-group MCP URLs could hand a workspace session a second copy of tools it
  already reaches — `mcp__mt__presentChart` and `mcp__mulmoterminal-render__presentChart` for one
  action. The session is now recorded as carrying the full GUI MCP **at spawn**, and the group URLs
  serve it nothing. Deciding it at spawn is what makes it independent of which URL the agent's MCP
  client happens to dial first.

  The obvious alternative — withhold our GUI MCP when the directory registered groups — would have
  re-broken [#1188](https://github.com/receptron/mulmoterminal/pull/1188): the groups do not cover
  the tools that belong to no group, `spawnBackgroundChat` among them.

  The record is also **released** when a session is respawned without the all-tools URL, which the
  log it lives in could not express before — it was append-only on the stated grounds that "nothing
  removes one". That stopped being true the moment a stale yes could stand a cell's groups down with
  nothing to serve them: a session id outlives its process, and one opened in the single view can be
  respawned as a project-directory cell. It now takes the same shape the tool-group log already uses
  for the same reason — an append log with a release marker, replayed in order, and a bare id still
  reads as a claim so existing files keep working.

- **Workspace cells and the single view start slower if you have several MCP servers configured**,
  because they now load them. The same trade MulmoClaude already makes on the same workspace.

### Fixed

- **Your claude.ai connectors, and your own MCP servers, now work in the workspace cell and the single view** ([#1338](https://github.com/receptron/mulmoterminal/issues/1338), [#1385](https://github.com/receptron/mulmoterminal/issues/1385)).
  Gmail, Calendar, Drive, Slack, Notion — anything authorised on your claude.ai account — were
  invisible to exactly the two kinds of session meant to be the most capable, along with
  `~/.claude.json`, your plugin MCP servers and the directory's own `.mcp.json`. A cell in any other
  directory had them all. `claude mcp list` said "Connected" the whole time, because that is the CLI
  running its own health check rather than reporting what a running session can see.

  Two flags were being pushed on one line. `--mcp-config` **adds** our GUI broker; `--strict-mcp-config`
  makes it the **only** source. So "give this session the GUI panel" also meant "cut it off from
  everything you configured" — for the single view since the beginning, and for the workspace cell
  since 4.0.0 gave it the same treatment. The two reports were filed separately, one as a regression
  and one as by-design; they are one line.

  The isolating flag is gone (deleted, not made an option — a one-valued flag is the same weld
  waiting to be re-made). What put it there was a worry that merging config layers would silently
  drop our own broker; measured on CLI 2.1.221, `--mcp-config` alone yields the broker **and** the
  connectors, while adding the strict flag yields the broker alone. MulmoClaude, which drives the
  same workspace, reached that conclusion at CLI 2.1.163 and has run without it since.

  A launcher chip running `claude` drops it on the same commit: parity with the cell beside it was
  why the chip carried the flag, so it is why the chip loses it.

  The rate-limit probe keeps its own `--strict-mcp-config`. That is a hidden session asking one
  question that needs no tools, where isolation buys 8.0 s to first window instead of 9–15 s.

- **A finished background task replaced the cell's task line with the harness's XML** ([#1384](https://github.com/receptron/mulmoterminal/issues/1384)).
  A session running a Monitor or a subagent showed `<task-notification> <task-id>…` on row 1 from the
  moment that task reported, and the AI title was then generated from it. "A harness-injected block
  is not a typed prompt" was already decided — but the commit that decided it touched only the path
  that **reads a transcript**, and the live `UserPromptSubmit` hook, which is what actually writes the
  header, never learned it. `preferredHeaderPrompt` could not save it either: its one guard drops
  short acks like "ok", and a 200-character XML block is the opposite of trivial, so it was taken as
  the session's most meaningful prompt and stayed.

  The judgment is now one exported predicate that both paths call, and the hook refuses an injected
  prompt before it becomes an effect — which covers the header text and the AI title together, and
  through them the session list, the remote host's terminal screen, and the Web Push body. Refusing
  means "change nothing", not "clear it", so the task the user actually typed stays on screen while
  the background task reports.

  `<system-reminder>` joins the list defensively. Across every transcript on the development machine
  — 9,902 files, 26,465 user lines — it has never once led a user line, and running the new predicate
  over all of them refuses exactly the same 4,832 lines as the old one: no real prompt changes hands.
  The anchor is what makes that safe, and it is load-bearing: 591 of those lines *mention*
  `<task-notification` mid-sentence, and matching them would delete the prompt instead of the
  injection.

- **Changing the directory in an empty cell's launcher no longer leaves the previous directory's sessions clickable** ([#1375](https://github.com/receptron/mulmoterminal/pull/1375), [#1372](https://github.com/receptron/mulmoterminal/issues/1372)).
  Resume history, worktree rows and script chips stayed on screen showing the **old** directory's
  entries until a new response arrived, roughly a 300 ms debounce plus a round trip. Those sessions
  are real, so clicking one **opened exactly that session** — one having nothing to do with the
  directory on screen.

  The three lists are now emptied the instant the field changes, in-flight responses are dropped by
  advancing a request token, and one `Loading this directory's sessions, worktrees and scripts…` line
  stands in for all three. One line rather than three skeletons, because a per-section skeleton would
  invent headings for sections this directory may not have — a non-git directory has no worktrees.
  The launch button stays pressable while loading: the "this worktree is in use" warning needs the
  worktree list, but it was previously judging against *another directory's* list, which was worse,
  and the server refuses for real either way.

- **A corrupt sidecar no longer makes a session vanish from the list** ([#1390](https://github.com/receptron/mulmoterminal/pull/1390)).
  The new sidecar's `scannedTo` is untrusted JSON on disk, and it was validated with
  `typeof === "number"` — which accepts negatives and fractions. That value becomes a file offset:
  `createReadStream(file, { start: -1 })` throws `ERR_OUT_OF_RANGE`, the session list catches the
  throw with `.catch(() => null)` and **drops that row**, and because the sidecar keeps being read the
  session stays gone rather than being rebuilt. `size` and `scannedTo` must now be non-negative safe
  integers and `mtimeMs` finite, folded into one named predicate so a reader can see what is being
  rejected.

- **The Windows daily CI is green again** ([#1400](https://github.com/receptron/mulmoterminal/pull/1400)).
  Two separate causes, both of them a **rule copied instead of called**. `os.homedir()` reads
  `USERPROFILE` on Windows, not `HOME`, so specs that redirected `HOME` to a temp directory had the
  implementation writing to **the runner's real home** — and the specs that did not check paths
  therefore *passed* while quietly polluting it, which is the worse half. And three specs built the
  transcript directory name themselves with `CWD.replace(/\//g, "-")`, while `projectSessionsDir`
  resolves the path first and folds every non-alphanumeric character, so `/Users/me/proj` is
  `-Users-me-proj` on macOS and `D--Users-me-proj` on Windows: the specs wrote transcripts where the
  reader never looks and then asserted on the empty result.

  Both now go through one place — `test/support/scratchHome.ts`, which sets both variables and
  **verifies `os.homedir()` actually returns the temp directory**, so a half-applied redirect fails
  on the spot with a reason instead of surfacing later as an empty directory. Verified by dispatching
  the Windows workflow at this branch twice: 10 → 7 failures after cause 1, green on 22.x and 24.x
  after cause 2.

- **Every request in `canvasOpenFile` has a deadline, and the plugin ordering is pinned** ([#1391](https://github.com/receptron/mulmoterminal/pull/1391)).
  Carried forward from a review that finished after its PR had merged. The reopen call blocks the
  Canvas from opening, so a server that never answers left the button pressed and nothing happening —
  which a user cannot tell apart from "this file cannot be shown". Separately, markdown and HTML are
  asked before the story branch in `buildCanvasCard`; if either ever accepted `.json`, **every story
  in the workspace would quietly open as that other thing**, with no error anywhere. That order is
  now pinned against the plugins themselves rather than against a reading of them, since a package
  upgrade is exactly how it would change.

- **The PR number in a work comment's own patterns is bounded** ([#1383](https://github.com/receptron/mulmoterminal/pull/1383)).
  The milestone lines are read back out of a body **anyone on the issue can edit**, and the pattern
  accepted a digit run of any length — `Number("9".repeat(20))` is `1e20`, which the next edit would
  have written back as `- PR #1e+20`. The bound moved into the pattern (ten digits: far more than any
  forge issues, still exact as a `Number`), so an oversized line now fails to match at all and is
  dropped like any other line that is not what render wrote.

### Performance

Five call sites re-read whole transcripts on every request. All five now resume an **incremental
fold** — memory, then a sidecar on disk, then only the bytes that were appended — through one shared
`createTranscriptFold`. Every number below was measured on real transcripts on the development
machine, against copies so the originals were untouched.

- **The session list** ([#1379](https://github.com/receptron/mulmoterminal/pull/1379), [#1377](https://github.com/receptron/mulmoterminal/issues/1377)).
  `/api/sessions` read the 50 most recent transcripts **in full on every request** to extract three
  fields — 4.8 s on a 1.1 GB project, 8.7 s on a 2.1 GB one, to return 17 KB of JSON. The line count
  never changed; the bytes behind the lines did, which is why it got slower the more you used it.
  Unchanged file: **not one byte read**. Grown: only the new part. Shrunk or rewritten at the same
  length: read from the start. The first read does not read everything either — large files are read
  from **both ends** (256 KB head / 512 KB tail), but that window is a fast path and **not** the
  answer: if the three fields are not all found it falls back to the whole file, because "not in the
  window" and "not in the file" are different facts. The window is sized from measurement, not
  instinct — across the 60 transcripts over 5 MB here, the first `user` record sits at most 26.6 KB
  in and `ai-title` / `last-prompt` at most 52.8 KB from EOF; the window is about ten times that.

  | project | 50 most recent | before (every time) | after, first | after, subsequent |
  |---|---:|---:|---:|---:|
  | mulmoterminal4 | 28 MB | 117 ms | 44 ms | **0–1 ms** |
  | mulmoclaude3 | 1,135 MB | 4,670 ms | 492 ms | **1 ms** |
  | mulmoclaude2 | 2,104 MB | 8,700 ms | 2,057 ms | **0–1 ms** |

- **…and it survives a restart, and other processes** ([#1387](https://github.com/receptron/mulmoterminal/pull/1387), [#1386](https://github.com/receptron/mulmoterminal/issues/1386)).
  The fold above lived in **one process's memory**, so two places still paid in full: a restart, and
  every other copy of the app. On this machine eight MulmoTerminals run against the same
  `~/.claude/projects`, each warming the same 500 MB separately. The fold and its offset are now
  persisted to a small JSON beside the transcript. A second process sees 2,112 MB in **23 ms**
  instead of 1,795 ms, and the whole index for two projects is 24 files / 96 KB.

  The **10 MB threshold** comes from the distribution of 9,883 real transcripts / 9.6 GB: the median
  is 93 KB, files over 10 MB are 82 of them but **82% of all bytes**. A sidecar is an invitation for a
  *wrong* answer to survive a restart, so it is distrusted aggressively — version mismatch, file
  shrunk, same size with a moved mtime, offset past EOF, value failing its type guard, malformed JSON:
  each silently rebuilds. It also hashes the **first 256 bytes**, because `(mtime, size)` cannot tell
  "appended to" from "replaced by something longer", and a sidecar may be reading a record written
  days ago. Writes are tmp + rename, since eight processes share the directory.

- **Cost and the timeline overlay** ([#1392](https://github.com/receptron/mulmoterminal/pull/1392)).
  `/api/cost` summed up to 200 transcripts on every open — 2.4 s on a 1.1 GB project — and the
  timeline read a whole transcript for its most recent 300 events, 2.2 s on a 508 MB session. Both
  now resume: 0–1 ms warm, and 3–13 ms for a fresh process reading the sidecar. **The first read is
  deliberately not faster**: unlike a title, a total cannot be answered from part of a file. What
  changed is that "every time" became "once".

- **The session summary, which every grid cell requests at the end of every turn** ([#1395](https://github.com/receptron/mulmoterminal/pull/1395)).
  Its cache was keyed on `(mtime, size)`, which can only skip a file that has **not changed** — so the
  session you are actually working in, the one most likely to be huge, re-read in full **every turn**.
  On a 508 MB transcript that is 2.15 s with the event loop blocked, freezing every terminal in the
  app. After one appended turn: **3 ms**. This fold was the last one that could not share the common
  path, because it accumulated **raw records** — every `user` record (13,664 of them here) to pick the
  most meaningful prompt at the end. The fix was to move the *rule* rather than re-derive its answer:
  "last non-trivial prompt → last prompt → the `last-prompt` record" only ever needs **three strings**,
  so it folds into a `PromptTrail` as records arrive.

- **The decision scan** ([#1404](https://github.com/receptron/mulmoterminal/pull/1404), [#1402](https://github.com/receptron/mulmoterminal/issues/1402)).
  The last one, behind `/api/decisions` (the `mulmoterminal-decisions` skill) and a six-hourly digest
  tick. 484 MB re-read on each: 2.2 s, event loop blocked. After one appended turn, **1.3 ms**; a
  second process resuming from the sidecar, **4.5 ms**. Across a whole 65-transcript / 2.4 GB project,
  a cold-but-indexed process went from 5,547 ms to **66 ms**.

### Internal

- **One bounded fetch for the whole UI** ([#1398](https://github.com/receptron/mulmoterminal/pull/1398), [#1393](https://github.com/receptron/mulmoterminal/issues/1393)).
  `src/` had **80 `fetch` calls and 10 deadlines**, and those 10 were the same
  `AbortController` + `setTimeout` + `clearTimeout` written out in ten different files. A request with
  no deadline does not fail — it does **nothing, forever**, and the screen cannot tell that apart from
  "there was nothing to show". 79 of the 80 now go through one helper, in three tiers: 8 s for
  ordinary `/api` reads and writes, 60 s for anything that shells out (git, `gh`, whisper), 300 s for
  media bytes.

  Reading the server changed the answer twice, and guessing would have got both backwards.
  `/api/pick-file` looks like an ordinary POST but spawns a native dialog and answers when the
  **user** finishes choosing — it is the one route deliberately left unbounded, since any number there
  is a guess at how long a person takes. `/api/transcribe/model/download` looks like the slowest call
  in the app, but it starts the download and returns the status immediately, so it takes the default.

### Docs

- **Who builds this, in the README, the FAQ and `facts.json`** ([#1405](https://github.com/receptron/mulmoterminal/pull/1405)).
  It was not written down correctly anywhere, and `docs/facts.json` — the machine-readable file
  comparison sites and language models read — named the wrong organisation entirely. It is
  **receptron**: Satoshi Nakajima and Isamu Arimoto, who have been shipping open source together
  since 2015. The FAQ gains "Who builds this, and will it still be here next year?", which answers by
  pointing at the MIT licence rather than by promising anything.

- README project-name formatting ([#1406](https://github.com/receptron/mulmoterminal/pull/1406)).

### Chores

- Dependency updates ([#1373](https://github.com/receptron/mulmoterminal/pull/1373)) — plugin
  packages, security tooling, WebSocket support, TypeScript execution and lint utilities.

## mulmoterminal@4.3.1 — 2026-08-04

> **Setup guide:** [The workspace chip says WORKSPACE](https://receptron.github.io/mulmoterminal/guide/en/v4.3.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.3.1.html))

A polish release on the day 4.3.0 shipped: the chip that release added now names its
**role** instead of a folder, and a duplicated poll behind two header chips is one function.

### Changed

- **The workspace chip is labelled `WORKSPACE`** ([#1365](https://github.com/receptron/mulmoterminal/pull/1365)).
  Every other chip is a *place* — the basename of a directory you have launched in. This one is a
  *role*: the base a session works from, the only directory every GUI tool reaches, where the shared
  wiki / collections / accounting live. Calling it `mulmoclaude` said the least interesting true
  thing about it, and made it look like one project among the others. Upper-case because its
  neighbours are lower-case basenames, so it does not read as a directory name either.

  It overrides the "keep the user's label" rule 4.3.0 introduced — for this chip the role is worth
  more than a name someone typed. The real path stays in the hover, where every other chip keeps it.
  The **screen-reader name is separate from the label**: the other chips say where they go by saying
  their directory, and this one does not, so it announces `the workspace, <path>`.

### Fixed

- **Two header chips shared a poll by copying it, and the copies had drifted** ([#141](https://github.com/receptron/mulmoterminal/security/code-scanning), the repository's only open code-scanning alert).
  `useGitStatus` and `useWorkItem` each carried the same visibility-aware polling lifecycle — mount,
  window focus, a tick, and the matching teardown. Extracted into `usePollWhileVisible` rather than
  suppressed, because the drift was the interesting part: only `useWorkItem` listened for
  `visibilitychange`, added there in review because switching browser **tabs** fires that and not
  `focus`. So **the git chip showed a stale branch on a returning tab** until its next tick. One
  definition fixes that as a side effect, which is the argument for extracting over ignoring.

  `remoteHostSelfHeal.ts` keeps its own copy of the visibility check deliberately: it is not a
  composable, it also heals on `online` and on a socket reconnect, and its tick is unconditional
  because a heal is a no-op when already connected. Said so in the new file, so the next reader does
  not fold it in.

  Measured with the jscpd version CI pins (5.0.12 — the `npx` default reports a different set): one
  clone on main at `useGitStatus.ts [30:69 - 43:56]`, 59 tokens, which is the alert's exact span, and
  zero after. The alert closed on the first scan of main.

### Docs

- The 4.3.0 changelog's setup-guide link text now matches that page's own title, as every earlier
  entry does.

## mulmoterminal@4.3.0 — 2026-08-04

> **Setup guide:** [The workspace is one place, and an Enter that means 変換](https://receptron.github.io/mulmoterminal/guide/en/v4.3.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.3.0.html))

Two things you can see. **The workspace now behaves as one place** rather than four: whichever way
you start a terminal there — a claude cell, a codex cell, or a launcher chip — it reaches the same
GUI tools, and the launcher always offers the workspace as its first chip instead of leaving it to
the recently-used list. And **an Enter that confirms a Japanese IME candidate stays with the IME**,
in the session note and in the terminal, on every browser.

### Added

- **The launcher always offers the workspace, and says what it is** ([#1359](https://github.com/receptron/mulmoterminal/pull/1359)).
  The chip row was `cwdPresets` verbatim — a list `recordPreset` fills in as you launch things, and
  one the user can delete entries from. So the single most important directory was **missing until
  you had launched there once, and gone for good if you ever pressed its ×**. It is now synthesised
  in front of the list: always first (outside `orderByDirPriority`, which ranks the directories a
  user configured against each other — the workspace is not in that competition), never duplicated
  when it is already a preset, and keeping the label the user gave it. With `defaultCwd` unresolved
  it adds nothing, rather than offering a click to a directory nobody chose.


  It carries the `workspaces` icon and no × — a synthesised entry has nothing to remove, and
  removing it would only bring it back on the next render. The frame and background are deliberately
  **untouched**: those already mean "a session is running here", and [#1106](https://github.com/receptron/mulmoterminal/issues/1106)
  was that exact doubling-up reported as a bug.

### Changed

- **In the workspace, every way of starting a terminal reaches the same GUI tools** ([#1358](https://github.com/receptron/mulmoterminal/pull/1358)).
  `carriesFullGuiMcp` only looked at claude cells, so four terminals in **the same workspace
  directory** had four different tool sets depending on how they were started — a codex cell got
  only the groups registered for the directory, and a `claude` launcher chip got **nothing at all**,
  so the Canvas never appeared. The cell beside you had tools you did not, for no reason you could
  see.


  The predicate moved from `spawn-claude.ts` to `mcp-config.ts` — it now has three callers (claude's
  argv, codex's `-c`, a chip's command line), and living inside the claude spawner is what let the
  drift happen. Two costs are accepted rather than hidden: codex approves MCP servers **per server**,
  so an all-tools URL auto-approves external accounts and paid generation in one go (already true
  for claude in the same cell — what closed is the asymmetry); and a `claude` chip is given
  `--strict-mcp-config`, so **that terminal does not load the user's own MCP servers**. Both are in
  the README.

- **The single-view GUI MCP server id is `mt`** ([#1355](https://github.com/receptron/mulmoterminal/pull/1355)).
  An MCP client always qualifies a tool with its server id — `mcp__mulmoterminal-gui__presentChart`
  for Claude Code, `mcp-mulmoterminal_gui-presentChart` for Codex — and that id is paid **once per
  tool, on every listing, for the life of the session**. Seventeen characters repeating what the
  surrounding config already said.

  Only this id moved. The per-group ids (`mulmoterminal-render`, …) are **keys in `.mcp.json` files
  users wrote**, and renaming those breaks working setups silently; that needs a migration, not an
  edit. So the same tool is `mcp__mt__presentChart` in a workspace cell and
  `mcp__mulmoterminal-render__presentChart` in a project cell — deliberate, and now written down in
  the README, in both constants, and in CLAUDE.md so it is not "fixed" later.
  `LEGACY_GUI_SERVER_IDS` keeps recognising our own past output, which matters in two places: the
  reserved-id list, and the Antigravity config merge that deletes our entry by id (without it,
  `mulmoterminal-gui` would sit in `.agents/mcp_config.json` forever).

### Fixed

- **Enter confirms the IME candidate instead of saving the note half-converted** ([#1353](https://github.com/receptron/mulmoterminal/issues/1353)).
  Typing れびゅー, converting to レビュー and pressing Enter to accept it saved the **unconverted**
  text and closed the box — and with the box gone there was no second chance. Reported by
  @mikkegt, who also spotted that Escape had the same hole; it did, and it was worse, since Escape
  mid-composition means "drop this candidate" and it was discarding the whole sentence.

  The `isComposing` guard the rest of the repository uses is not enough on its own: **Safari fires
  `compositionend` BEFORE the confirming keydown**, so the flag is already false when the handler
  runs. Chrome and Firefox fire it after, which is why they looked correct. MulmoClaude had answered
  this already with a short window after `compositionend`; that composable is ported here with its
  shape and constant intact, so someone running both apps does not get two behaviours from one
  keypress.

- **The same gap in the terminal, where it cost more** ([#1364](https://github.com/receptron/mulmoterminal/pull/1364)).
  The four guards the report pointed at — `terminalSubmit`, `keymap`, `terminalClipboard`,
  `gridShortcut` — are pure `(keymap, event)` functions, so `e.isComposing` is all they can see and
  Safari's ordering is invisible to them by construction. On Safari an Enter meant to accept 変換
  **submitted the half-converted line to the agent**. Composition is now tracked at the DOM boundary
  (`imeComposition.ts`, capture-phase on `window`) and the call sites ask; two insertions cover all
  four, because three funnel through one xterm handler. The pure guards stay — they are right for
  Chrome and Firefox, and this sits in front of them.

  A first cut of that tracker had a worse failure than the bug: module-level state that never reset,
  so a composition abandoned without its `compositionend` (a tab switch, an input torn down
  mid-word) left every later keystroke suppressed — no shortcuts, no terminal Enter — until reload.
  Caught in review; it resets on losing focus now, with a regression test for each path.

- **The test suite stopped leaving temp directories behind** ([#1345](https://github.com/receptron/mulmoterminal/issues/1345)).
  Measured at **51 per full run, now 0**. The machine it was found on had 42,000 `mt-*` entries in
  `$TMPDIR`, enough that `readdir` on it took 5.4s. `makeTempDir` only ever created, so all twenty
  callers leaked by construction; it records what it hands out and a setup file removes the lot when
  the spec file finishes. Two leaks the registry could not reach were traced individually: the
  rate-limit probe's directory is created by PRODUCTION code (which removes it correctly — the tests
  asserting the probe is still running never stopped it), and one spec's HOME **came back after
  deletion**, because `appendSessionToolGroup` is fire-and-forget and begins with `mkdir` recursive.
  `registry.ts` gained `whenToolGroupsPersisted()` so a caller can wait for a queue it otherwise had
  no handle on.

### Changed — tooling

- **Three files belonged to no tsconfig project at all** ([#1348](https://github.com/receptron/mulmoterminal/issues/1348)).
  `scripts/model-trials.ts`, `test/helpers/appRequest.spec.ts` and `vitest.config.ts` were checked
  by nothing — not `yarn typecheck`, not `build`, not CI. `tsconfig.node.json` naming `vite.config.ts`
  by filename was the cause, so it takes a pattern instead, and `test/helpers` is claimed as a
  directory (its browser half excluded by name, since it wants DOM types). Checking the orphaned
  spec immediately found four unused parameters in it. Verified by planting a type error in each of
  the three and confirming it is caught — 1,173 tracked files, 0 uncovered, because clean is not
  evidence of checked.

  `noImplicitReturns` goes on for app and node, measured at 0. It stays **off** for the server,
  decided rather than deferred again: 31 findings here and 27 more in test-server re-checking the
  same files — #1301's recorded 58, unchanged — across 33 Express handlers, every one of them
  `if (bad) return res.status(400).json(…)`. That is how an Express handler is written; rewriting 33
  of them to silence a house-style report buys no safety. `tsconfig.server.json` says so in place.

- **`sonarjs/void-use` is an error, and the reason it was off was not true** ([#1362](https://github.com/receptron/mulmoterminal/issues/1362)).
  It had been off since 4.2.0 on the reasoning that it forbids the `void` that `no-floating-promises`
  asks for. It does not: S3735 returns early for a thenable, for `void 0`, for an IIFE, and for a
  call it cannot type — and with no type information at all, for any call. Turning it on reported
  **three** findings, all in `tmux-size-sync.ts` and none of them a promise. Those are block bodies
  now and the rule is an error. It reported nothing against the **163** other uses of the operator
  in `server/`, `src/` and `common/`, the sixty-six from #1300 among them — which is the point: the
  two rules never fought, so nothing had to be chosen between them.

### Docs

- **The pages are named for what people search for** ([#1352](https://github.com/receptron/mulmoterminal/pull/1352)). The
  content was already there and the titles were not: "Basics" is where
  `run multiple Claude Code sessions` is answered, "Scenarios" is where
  `Claude Code worktrees` is. Nine pages per language retitled in frontmatter only — **not one word
  of body text changed** — plus a comparison page and a `facts.json`.
- **Every cell is a real pty** ([#1360](https://github.com/receptron/mulmoterminal/pull/1360)). The app is a terminal and an
  agent is one of the things you run in it; the code says so and the README did not. Which is also
  the missing explanation for why the one-session-per-worktree limit applies to **agents only** — a
  shell or a `yarn dev` can sit in the same worktree an agent is working in. Added to the README and
  to the FAQ's tmux answer, in both languages, without touching the existing headings.
- **Which Claude sessions carry the whole GUI MCP** ([#1354](https://github.com/receptron/mulmoterminal/pull/1354)). The README read as
  though every spawn got it. The guide had been corrected in #1309; the README had not.
- **How the workspace directory is settled** ([#1346](https://github.com/receptron/mulmoterminal/pull/1346)): `--cwd`, then
  `CLAUDE_CWD`, then where you ran it — written as an order rather than a list of things that "take
  precedence", in both languages.
- **Who builds this** ([#1349](https://github.com/receptron/mulmoterminal/pull/1349)), which the README never said.
- **The 4.2.0 guide's two visual changes have screenshots** ([#1344](https://github.com/receptron/mulmoterminal/issues/1344)),
  the pane expansion as a before/after pair because a single frame cannot show a width change. The
  hero GIF was retaken now that `done` is green on a tile too ([#1340](https://github.com/receptron/mulmoterminal/issues/1340)).

## mulmoterminal@4.2.0 — 2026-08-03

> **Setup guide:** [Self-hosted GitLab, panes that take the whole terminal, and worktrees that keep their colours](https://receptron.github.io/mulmoterminal/guide/en/v4.2.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.2.0.html))

Four things you can see: a self-hosted GitLab works by naming it in one config key, the Canvas and
Tools panes can take the whole terminal area, a new worktree keeps the project's colours instead of
arriving blank, and a terminal that has stopped accepting input either repairs itself as you type or
says why it cannot. Underneath, the two type-safety programmes ([#1300](https://github.com/receptron/mulmoterminal/issues/1300),
[#1301](https://github.com/receptron/mulmoterminal/issues/1301)) are finished: **407 `no-unsafe-*`
findings are zero and the rules are errors**, `noUncheckedIndexedAccess` is on, and `yarn typecheck`
finally looks at the whole repository rather than two fifths of it.

### Added

- **A self-hosted GitLab works once you name it** (#1332). `gitlab.hogefuga.com` used to get one
  sentence saying MulmoTerminal reads github.com and gitlab.com, and nothing else. Declare the host
  in the global config and it goes down the same path gitlab.com does — the PRs & Issues lists,
  starting work from an issue, work comments, and creating a merge request:

  ```json
  { "gitlabHosts": ["gitlab.hogefuga.com"], "prRepos": ["gitlab.hogefuga.com/group/project"] }
  ```

  An undeclared host now names the key to add rather than just refusing. `--repo` is passed as a
  full https URL for **every** GitLab host including gitlab.com, which is not tidiness: measured
  against glab 1.111.0, `--repo gitlab.nonexistent.invalid/group/project` asks **gitlab.com** for a
  project by that name and 404s, so the short host-qualified form silently queries the wrong server.
  `github.com` is rejected as a value, since it is an easy thing to write and an expensive thing to
  get wrong. Not covered: ports (`prRepos` entries cannot hold a colon), http-only instances, and
  GitHub Enterprise. The host list is read from the in-memory config, so an edit through Settings
  applies at once while a hand-edited `config.json` needs a restart — the same rule `prRepos`
  already follows. There is no Settings UI for it yet, by request.

- **The Canvas and Tools panes can take the whole terminal area** (#1333). The expand button in each
  pane's header (`open_in_full` / `close_fullscreen`) gives the pane the entire zoom row while it is
  held. It covers **only the enlarged terminal** — the cockpit roster to the left and the filmstrip
  below sit outside that row and do not move, verified in both zoom modes. The terminal is moved
  off-screen at full size rather than hidden, because an xterm with `display: none` shrinks to zero
  and comes back mangled (the same reason as #1125, and the same trick list mode already plays on the
  tiled grid). Tools gained the identical button pair in the identical position, since two panes
  sharing one slot must not need to be learned twice. Canvas also gained a Close at the right end,
  matching Files and Tools, and lost its tools button — the Tools pane still opens from each cell's
  own header.

  **The expanded state is deliberately not remembered.** The first cut persisted it, and reopening
  the pane then restored it on top of the terminal: a pane over the terminal is a surprise every time
  except the moment you asked for it, and what it hides is the thing being worked on. It resets on
  every `setRightPane` — reopening the same pane, switching panes, or reloading all start split.
  Which pane was open and how wide it was are remembered as before. Canvas and Tools share the state,
  so at most one thing ever covers the terminal.

- **A new worktree inherits the project's settings, one hue step off** (#1317). `.mulmoterminal.json`
  is normally gitignored, so `git worktree add` produced a directory with no config in it at all:
  the cell lost the project's colours, name badge, model and grid rank, and — being unranked — fell
  to the end of the priority sort. Three cells of one project looked like three unrelated ones. A
  worktree is now given its own config derived from the project's: `name` / `theme` / `colors` /
  `fontSize` / `fontFamily` / `provider` / `model` copied as written, the seven chrome colours
  rotated **12 degrees further around the hue wheel per worktree** so a project's trees read as a
  gradient, and `orderPriority` at the project's rank **+ 1** so each sits directly after the
  project it was cut from. Hue only, because saturation and lightness carry the contrast a colour
  was chosen for — which also means a grey like `headerTextColor: "#ffffff"` has no hue to move and
  survives untouched, with no special case. `sound` / `sounds` / `addDirs` are deliberately not
  carried: they name paths inside the project directory that the worktree has no copy of, and
  `addDirs` resolves against whichever directory holds the file, so copying it would quietly grant
  a different set of folders. Written only where git would **ignore** the file — an untracked file
  in a worktree's `git status` is not merely untidy, since `isDirty` reads that same status and
  MulmoTerminal refuses to remove a dirty worktree, so the app would have blocked cleanup over a
  file it wrote itself. An existing config in the worktree is never overwritten. The write happens
  inside `createWorktree`, so the launcher's **＋ New worktree** and the issue-started path both get
  it rather than one of the two.

### Changed

- **A finished turn is green in the grid too, not just in the roster** (#1307). The four attention
  states are painted in two places — the grid cell paints its own chrome, the cockpit roster row
  paints its own (they are different components on purpose; see `docs/grid-view-modes.md`) — and
  they disagreed about exactly one state. `blocked` was amber on both sides, `idle` neutral on
  both, but `done` was the theme **accent** on a cell and **green** on a roster row. Two costs:
  `working` is also the accent, so on a tile the two blues were hard to tell apart at the distance
  you actually scan a grid from; and enlarging a session changed the colour of "this one finished"
  under you, so the state colours never became something you knew without thinking. The cell's
  `done` frame, ring, header wash and dot are now the same green, giving **working = blue, done =
  green, waiting = amber** in every view. The green moved to one `--done` token that the cell, the
  roster row, the roster/thumbnail dot and its pill all name, so the two sides cannot drift apart
  again, and a spec holds them to it. The toolbar's `done` tally went green as well — via `--ok`
  rather than `--done`, because that one is text and `--done` is a fill colour that reads at 2.3:1
  on a white panel. The roster is unchanged: its green is what everything else moved to.

### Fixed

- **A terminal that will not take input now repairs itself as you type, or says why it cannot**
  (#1306). Two different paths swallow keystrokes in silence, and both look identical from the
  outside — "input is broken."

  The first is xterm 6.0.0's `Buffer.resize` bug ([xtermjs/xterm.js#6063](https://github.com/xtermjs/xterm.js/issues/6063),
  still open upstream, so the version is pinned): the write queue jams permanently, keystrokes keep
  reaching the pty, and nothing that comes back is ever drawn again. The repair already existed
  (`guardBufferHealth` → `rebuildTerminal`, #848), but it was only reachable from `fit()` and from
  receiving an output frame — and an **idle** cell gets neither. The cell most in need of repair was
  the one least able to ask for it, so it stayed dead until a reload. Typing is the one signal such a
  cell does receive, and it is now a third trigger. Pointer reports are excluded via `isTypedInput`,
  the same reading of "input" as everywhere else (#992).

  The second is a keystroke sent to a socket that is not `OPEN` — during reconnect backoff, or after
  `superseded`. It was dropped without a word. The status pill did say `disconnected`, but the header
  carrying it is hidden in the filmstrip, and nobody watches a pill while typing. The manager now
  tells the view and a temporary banner appears, with a matching `console.warn` that distinguishes
  the two silences after the fact: socket down, or terminal stopped drawing.

- **The dropped-input notice reaches every path, and says so again when it lapses** (#1315, #1316).
  Follow-ups found while reviewing #1306. `submitText` / `pasteText` / `pasteAndSubmit` merely
  returned `false` on a closed socket, and only `TerminalCell.vue` looked at the return value — the
  header buttons and the Skill menu discarded it, so **pressing them while disconnected did nothing
  and explained nothing**. The notice moved into the manager, so no call site had to change. The
  banner was also armed once per disconnect and only reset on `sock.onopen`; backoff retries
  indefinitely at a five-second ceiling, so one stretch can run for hours while the banner lives six
  seconds — every attempt after the first was silent. It now re-arms on a cooldown equal to its own
  lifetime, while the log line stays one per stretch. The wording moved from "what you typed" to
  "what you sent", because someone who pressed a button did not type.

### Changed — dependencies

- **gui-chat-protocol 2.0.0**, with exactly one copy in the tree (#1342). 2.0.0 removes the
  return-position-only type parameter from `dispatch` / `subscribe` / `getConfig` and takes a reader
  instead, so MulmoTerminal's `BrowserPluginRuntime` had to follow; `@mulmoclaude/*` (core and eight
  plugins) and `@mulmochat-plugin/generate-image` all move to 2.0.0 with it, and
  `@receptron/task-scheduler` to 1.0.3 to satisfy core's peer range. One copy is a requirement rather
  than tidiness: `PLUGIN_RUNTIME_KEY` is a Vue `InjectionKey`, so two copies are two Symbols and a
  plugin View cannot receive the runtime the host provided.

  The `dispatch` half is **not reachable by typecheck** — TypeScript relates overloaded targets
  leniently, so the old `as T` implementation still compiled against the new signature while
  ignoring a caller's `parse` and returning raw JSON. Its behaviour is pinned by tests instead.
  `subscribe` also gained a guard that drops an unparseable frame rather than the channel: the reader
  idiom the protocol documents is `Schema.parse(raw)`, Zod's `parse` throws, and without the guard one
  malformed frame would take every other subscriber on that channel down with it. Removing the guard
  turns its test red.

- **`@mulmoclaude/markdown-plugin` 1.6.0** (#1324), with `@mulmoclaude/core` raised alongside it.
  Bumping the plugin alone installs and typechecks cleanly — and ships **two** copies of core,
  because yarn satisfies the plugin's newer range with a nested one.

### Changed — type safety

[#1300](https://github.com/receptron/mulmoterminal/issues/1300) and
[#1301](https://github.com/receptron/mulmoterminal/issues/1301) are both closed.

- **`no-unsafe-*` went from 407 findings to zero, and the five rules are errors** (#1321, #1325,
  #1326). Server first (145 → 0), then the UI (262 → 108, then 0). Excluding `.vue` was not enough:
  four `.ts` files that import a type **from** a `.vue` inherit the same blind spot, and the
  exclusion list now names which `.vue` each one imports. Real defects fell out — `createSessionStore`
  gained a required `isEntry` (optional would have defaulted back to "accept everything"),
  `useAppConfig.loadConfig` now rejects a broken entry at load rather than only at save, and
  `TerminalCell`'s `SessionDetail` type was deleted because `/api/session/:id` does not return `id`,
  which four failing tests revealed the moment a guard was added.
- **`noUncheckedIndexedAccess` is on for the shipped code, all 118 findings fixed** (#1301). #1301
  had estimated 445 and called it separate work; measured against the app it was 118, every one
  mechanical. Specs are explicitly exempt — a test indexing its own fixture is noise, and that is 233
  of the findings. It also **removed** lint false positives: `sonarjs/different-types-comparison`
  fell 9 → 4, because a guard like `process.argv[2] === undefined` only looked impossible while the
  flag was off.
- **The `as` and `!` bans now reach Vue templates** (#1339). `consistent-type-assertions` was already
  an error with `**/*.vue` in `files`, and had **never once reported** an `as` inside `<template>`:
  `vue-eslint-parser` exposes the template as a separate AST that typescript-eslint's rules do not
  walk. Written as `vue/no-restricted-syntax` selectors, the only rule that walks it. Two findings
  repo-wide, both resolved by narrowing in `<script>` rather than casting; `as const` is exempt.
- **The eight type-aware sonarjs rules were judged one finding at a time** (#1300). Eighteen findings
  read individually: three real, fifteen false positives or deliberate. The false positives are
  **structural**, so the rules are off rather than each finding suppressed. sonarjs warnings 18 → 5,
  total lint warnings 23 → 10.
- **`await-thenable` and `no-base-to-string` at error** (#1300), all 19 findings fixed.
- **Sixty-six unawaited promises are marked `void`** (#1300), warnings 102 → 33. None was a real bug;
  the value is that the next floating-promise warning means somebody actually forgot an `await`.
  `sonarjs/void-use` is off, since it forbids exactly what `no-floating-promises` asks for.
  **Corrected in [#1362](https://github.com/receptron/mulmoterminal/issues/1362):** that last sentence
  was wrong. The rule excludes promises, so it never saw any of these sixty-six, and it is an error
  again — see the Unreleased entry above.
- **Type information reaches `.vue`** (#1300), which made `no-floating-promises` visible in SFCs for
  the first time (34 → 66 findings). The wiring is two edits and one of them is a trap: naming `.vue`
  in the type-aware block's `files` replaces `vue-eslint-parser` and every SFC fails to parse.
- **Filename sorting is explicit and locale-independent** (#1300). `localeCompare` would have been
  wrong here: these are zero-padded date directories and ISO timestamps, so a locale-ordered sort
  gives a different answer per machine.

### Changed — tooling and tests

- **`yarn typecheck` covers the whole repository** (#1312). It had been looking at `app` and `node`
  only — **server and test were never checked**, which is what the CLAUDE.md warning about "passes
  locally, fails in CI" existed to paper over. Root `references` went 2 → 5, `typecheck:server` and
  `typecheck:test` are gone, and CI's three steps collapsed to one. Proven by planting a type error
  in each of the four areas and confirming all four are caught; the old config reported **0 errors**
  for the same server error. It is also slightly faster cold (13.3s vs 14.1s), because `-b` shares
  work across projects.
- **153 server specs run in the node environment** (#1331). They touch no DOM but were standing up
  jsdom anyway. One line each, no test bodies changed. Measured at `--maxWorkers=4` to mimic the CI
  runner: median duration 84.30s → 62.88s, median `environment` time 181.32s → 104.70s.
- **The first test in a file no longer pays for module loading** (#1314). `await import("…/Foo.vue")`
  inside an `it` pulls the component's whole module graph through the transform and bills it to that
  test's `testTimeout`. `GridView.spec.ts`'s first test measured import=2132ms against mount=18ms.
  Four specs went from 27.5s to about 0.1s combined; `cellChromeColors.spec.ts` alone was 11084ms
  with a 15s limit, and was the next thing due to turn CI red.
- **Route specs no longer make socket round-trips** (#1314). `presentPathRoot.spec.ts` tested
  deterministic middleware through eight unnecessary round-trips, which spin the event loop orders of
  magnitude more than a plain assertion and made it the first casualty of a busy runner. Thirteen of
  the fourteen hand-rolled `app.listen(0)` specs moved to an in-process helper.
- **`probe-transcript.spec.ts` gets a budget matched to what it measures** (#1328). It writes 601
  files and reads them back — 1200 real disk operations this process does not control — against a
  15s default. Now an explicit 60s, about six times the worst observed 9.7s, so a genuine hang is
  still caught. The 601 stays: it is the claim the test makes.

### Docs

- **Which directory to launch a cell in** (workspace vs project), in both languages — a question with
  the answer scattered across a config table, an environment-variable table and a 2.8.0 release page,
  and absent from all three places a reader would look (#1309).
- **The worktree close dialog** now has screenshots and prose in both guides; the creation side was
  documented and the cleanup side was not (#1322). Capturing it turned up a rule worth keeping:
  `deviceScaleFactor: 2` bakes xterm's glyphs at double size, so any shot containing a terminal has to
  be taken at 1.
- **The hero GIF matches the current 4.1 UI** (#1305), re-shot as a 3x3 grid of live sessions,
  enlarging one, typing, and returning.

## mulmoterminal@4.1.1 — 2026-08-02

> **Setup guide:** [Usage that stops saying n/a, and 300 lines of scrollback on the phone](https://receptron.github.io/mulmoterminal/guide/en/v4.1.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.1.1.html))

A maintenance release. The visible parts are a usage figure that no longer sticks at `n/a`, a phone
terminal you can actually scroll back in, and GitLab worktrees reaching parity with GitHub ones.
The bulk of it is invisible: 149 type assertions removed from the app, and the rule that forbids
them promoted to an error.

### Fixed

- **The header's usage figure could stick at `n/a` forever** (#1298). The rate-limit probe typed its
  question into the TUI blind — open it, wait a fixed moment, send keystrokes. On a machine where
  the TUI needed longer than that moment (slow disk, large MCP config, cold cache) the keystrokes
  landed before anything was listening, so the question was never asked and no answer came back.
  Every later probe repeated it, which is why the state was permanent rather than intermittent. The
  question is now a positional argument to `claude`, and the probe runs with `--strict-mcp-config`
  so a user's own MCP servers are not loaded just to answer it. Diagnosed by measuring on real
  hardware rather than from the rendering side, where the symptom appeared.
- **Windows CI had been red on every run since #1226** (#1269). One assertion in
  `presentPathRoot.spec.ts` spelled a session cwd in a way the platform does not.

### Added

- **The phone's terminal returns 300 lines of scrollback** instead of the visible pane (#1274).
  Both the tmux path and the headless fallback ask for the same history, and the window is decided
  in one place, so a host with tmux and a host without it answer identically for the same session.
  A 256 KiB ceiling accompanies the line count: the reply travels in a Firestore command document,
  and "bounded by rows × cols" stopped holding once history was included.
- **GitLab worktrees reach parity with GitHub ones**, completing #981:
  - The **PR phase pill** appears for a GitLab merge request, and its hover tip explains *why* a
    merge request cannot be merged — something the phase alone cannot express (#1283).
  - **⧉ Open PR** creates the merge request, opens the existing one on a second press, and writes
    `Fixes #N` plus the clone footer into the body (#1279).
  - **Work comments** (`issueWorkComments`, off by default) post on start and on merge, and close
    the issue on merge — previously a no-op on GitLab repos (#1271).
  - `doctor` now checks for `glab`, and the docs that still claimed GitHub-only were corrected
    (#1287). `gh` remains required; `glab` is optional.

### Changed — type safety

Eleven pull requests finished [#1231](https://github.com/receptron/mulmoterminal/issues/1231):
every `as` type assertion is gone from the app, and
`@typescript-eslint/consistent-type-assertions` is now an **error** with a two-file allowlist, each
entry naming the upstream defect that would remove it.

Removing them surfaced real defects, not only untyped code:

- A config save whose validator named fields the interface does not have, so **saving quick
  commands or MCP servers emptied the list** (#1294). Caught in review; a round-trip test now pins it.
- `marked.parse(…) as string` could put the string `"[object Promise]"` through DOMPurify and into
  a rendered page (#1276).
- The presentHtml dispatch asserted its arguments past the package's own guard — the one whose
  contract says a non-string `html` **blanks the artifact** (#1296).
- `isUuid()` could be handed a non-string from persisted grid state (#1280).
- A remote-host payload asserted to be JSON is now converted through `JSON.stringify` itself, so
  the claim holds by construction rather than by imitation — after four rounds of review found
  divergences (`__proto__` keys, `Date`, the key passed to `toJSON`, boxed primitives) (#1288).
- `mergeSessionMeta` validated one field of a response and trusted the other four (#1282).

Other entries: #1273, #1278 (took the upstream fix from
[mulmoclaude#2721](https://github.com/receptron/mulmoclaude/pull/2721), which widened
`modalTeleportTarget` so a Shadow-DOM host no longer needs a cast), #1291, #1297, #1299.

### Changed — tooling

- **Two strictness flags** (`useUnknownInCatchVariables`, `noImplicitOverride`) and the `strict`
  that `tsconfig.node.json` was missing (#1302, part of #1301). The other three flags #1301 listed
  are **not** free — measured the way CI runs them, `noUncheckedIndexedAccess` costs 445 findings
  and `noPropertyAccessFromIndexSignature` 1,785 — so they stay open with the numbers recorded.
- **`no-floating-promises` and `no-misused-promises`** now run with type information, at `warn`
  (#1302, part of #1300). Enabling the type program also woke eight sonarjs rules that were already
  configured as errors but had never run; they are at `warn` pending #1300.
- **Duplicate code removed** — the four jscpd alerts are now zero, with unit tests on the extracted
  helpers (#1290, #1289).

### Docs

- **[Getting started](https://receptron.github.io/mulmoterminal/guide/en/getting-started.html)** is
  a new first page for the guide, taking a reader from an empty machine to a running
  `npx mulmoterminal@latest`. The sidebar now puts the beginner path first (#1295).
- The zoom-plus-Canvas screenshot the single-view removal had left missing (#1232).

## mulmoterminal@4.1.0 — 2026-08-02

> **Setup guide:** [GitLab in the PRs & Issues view](https://receptron.github.io/mulmoterminal/guide/en/v4.1.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.1.0.html))

The **PRs & Issues** view reads gitlab.com as well as github.com, and a GitLab issue starts work
the same way a GitHub one does. Nothing about an existing setup changes: a bare `owner/repo` still
means github.com, and no new configuration is required.

### GitLab in the cross-repo lists (#981 steps 1, 2a, 2b, 4a, 4c-1)

Five PRs, built in the order the pieces have to exist. Each one is a layer the next depends on.

**Tell an unsupported forge from no remote at all (#1217, step 1).** `parseGithubWebUrl` answered
`string | null`, and that null travelled to six call sites meaning two different things — "this is
a GitLab repo" and "this directory has no origin". Every feature downstream read it as "no GitHub
here" and removed itself, so a user on another forge got silence rather than an explanation. A new
layer answers `{ host, kind, path, webUrl }`; the 45 existing specs pass untouched, which is the
evidence the behaviour did not move.

**Let `prRepos` name its host (#1221, step 2a).** `gitlab.com/group/project` can now be stored —
`REPO_RE` allowed exactly two segments before, so the information could not even be saved. A first
segment containing a dot is the host; GitHub owner names may hold only alphanumerics and hyphens,
so the two forms cannot be confused. The "unsupported" message needed no new UI: `RepoPrs` and
`RepoIssues` already carry a per-repo `error`, the channel a failing CLI call uses.

**One place decides what repository a directory names (#1230, step 2b).** Five call sites each
wrote `repoFromWebUrl(await resolveGithubUrl(dir))`, with the same two-meanings-of-null problem.
Behaviour unchanged; what is new is that the forge sits beside the answer.

**Read GitLab merge requests and issues (#1246, step 4a).** Four things the real API taught, none
of which a type would have caught: `iid` and not `id` (which is unique across the instance and
appears in neither the UI nor the URL); `web_url` as given, since GitLab is moving issues to
`/-/work_items/`; `-F` means the output format on `mr list` and something else entirely on `issue
list`; and `issue list --opened` is deprecated, which running it says and the help does not.

**Start work on a GitLab issue (#1260, step 4c-1).** Two holes only running it end to end could
show: a GitLab clone was absent from `/api/repo-dirs` (correct when written, wrong the moment work
could start on GitLab), and the route stripped the host before calling down, so `group/project` read
as a GitHub repo. Both were one string carrying two jobs, now split — `repoIdentity` keeps the host
for matching a configured entry to a clone, `canonicalRepo` strips it for a CLI's `--repo`.

**The known limit:** a GitLab row's CI dot is usually blank. The merge-request list carries no
pipeline, and reading it costs one call per merge request — more than a cross-repo view can spend.
Widening `CiState` would express it but would change how GitHub rows render, which this release
deliberately does not do.

### One worktree per issue (#1219, #1222)

Starting work on the same issue twice created `issue/<N>-<slug>-2` silently. The second attempt now
opens what exists: reuses the worktree when no session is in it, opens the existing session when
there is one, and declines with a sentence naming the next action when somebody else holds it. The
`-2` suffix itself was correct code and is kept — it is what prevents two DIFFERENT tasks colliding.

### Header tooltips are immediate, and say more (#1235, #1247)

The cell header used the browser's own `title`. Both of its limits are unfixable: the delay before
it appears is browser behaviour that neither CSS nor JavaScript can change, and it holds one line of
plain text with nowhere to put what a chip had to truncate. Replaced with the app's own tooltip.

The work chip now shows the PR and issue TITLES — `prTitle` and `issueTitle` have arrived from the
server since #1014 and had been parsed and then never displayed, so a row reading `#2689 → #2688`
could not tell you what either was about.

### Fixes

**The header's git and work chips rendered in serif (#1251, #1252).** This app declares no font on
`<body>` and applies utilities per element, so an element that forgets falls back to the browser's
serif. Measured in a real browser rather than eyeballed: six elements were falling back, and these
two were the only ones in the header with no declaration.

**A Windows path read by POSIX rules in the session registry (#1213).** The registry's filesystem
doubles split paths the POSIX way, so a session could be recorded against the wrong directory.

**A NUL byte made a module invisible to grep (#1254).** `startIssueWork` built its lock key as
`${dir}<NUL>${issue}` with the byte written literally rather than escaped. The code was correct;
what it broke was reading the repository — a file holding a NUL is binary to `grep`, which skips it
SILENTLY, so three separate "every file that calls X" sweeps read every module except that one and
reported totals that were wrong without saying so. Three more files turned out to hold literal ESC,
all of them specs holding pasted terminal output. A test now checks the bytes.

### Phone

**Start work from an issue on the phone (#1184, #1216).** The host-side commands for listing issues
and starting work on one, with the constraint the protocol already documents: the phone never sends
a path, so the clone comes from what the server resolved rather than from the request.

**Run the seed, rather than leaving it in the box (#1255).** A phone has no Enter key to press, so a
seeded prompt sat there. `startIssueWork` takes `run`, which spawns with the prompt as an
`initialPrompt` — the existing injection path waits for the input box and submits it. The reply's
`ran` says the session was started to submit, not that a keystroke has landed; the typing happens
after the reply, once the TUI has painted.

**Desktop and phone share one options object (#1261).** The two had drifted into separate spawn
paths for the same operation.

### Antigravity

**List a workspace's conversations (#1096, #1218).** `GET /api/antigravity/sessions?cwd=`, written
against agy 1.1.9 installed and inspected rather than a guessed format. The cwd does not come from
agy — it records a conversation's workspace in three places and none of them answers "every
conversation in this directory" — so it is read from this app's own log and agy's transcript is
opened only for a title and an mtime.

### Internal

**Over 130 `as` type assertions removed (#1231), across 18 PRs.** Every one replaced by a real type
guard, and the lint rule that forbids them is now on as a warning. Nothing changes on screen; what
changes is where a wrong shape fails — at the boundary it enters, rather than several layers later
with a confusing message.

## mulmoterminal@4.0.0 — 2026-08-01

> **Setup guide:** [The grid is the app](https://receptron.github.io/mulmoterminal/guide/en/v4.0.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v4.0.0.html))

**Two things are removed in this release**, which is why it is a major: the **single terminal
view** and the **Docker sandbox**. Nothing you configured stops working — a stale `.env` key is
ignored rather than an error, and `/chat` lands on the grid instead of 404ing — but a screen you
may have bookmarked is gone, and everything it did now happens in the grid.

### The single terminal view is gone — the grid is the app (#1201, #1202)

Until 3.x there were two screens: the grid for supervising many agents, and a **single view** at
`/chat` for focusing on one, with its own toolbar, its own session sidebar and the GUI panel
(Canvas) on its right. That view is deleted. **Focusing on one agent is zooming its cell**, which
gives it the window and opens the Canvas beside it.

Everything the single view owned has a home:

| The single view had | It lives in |
|---|---|
| the settings modal | the grid's own |
| Canvas / tools panes | beside a zoomed cell |
| the session list | the cockpit roster, and the launcher's resume list for sessions off the grid |
| collections, wiki, accounting | the **Collections** door in the toolbar |
| one terminal filling the window | a zoomed cell |

**The content surfaces needed a door first**, and that is the other half of #1201. Collections,
Feeds, Wiki, Accounting and Files were gated to the single view — deliberately, because the grid is
for supervising agents and each of them replaces the whole screen anyway. With the view gone they
would have had no way in at all. **Collections now sits beside Grid** in the toolbar as a peer of
the views, and reveals Feeds / Wiki / Accounting / Files once you are inside: one button rather
than five, so a terminal user's row does not grow by four for surfaces they are not in. **Pull
requests is deliberately not content** — work under supervision belongs with the terminals.

Two things were found while building that door. **Feeds was showing the collection list** (the
overlay rendered the collections index for any index route, and that component filters feeds out);
it renders the feeds view now. **Pinned shortcuts moved** onto the row the overlay already had,
replacing the agent picker that was about to be deleted with the toolbar holding it — icon-only,
with the name still reaching a screen reader and the pointer.

**If you bookmarked `/chat`**, it now resolves like any other unknown URL: through `/`, to the
grid. Nothing errors.

### Everything the single view owned had to exist in the grid first (#1186, #1187, #1188, #1189, #1193)

The deletion above was the last step of a sequence, and each step is a change you can see.

**A workspace cell now carries the full GUI MCP (#1187).** One wire flag used to decide two
unrelated things — *is this a grid cell* and *does it carry the GUI MCP* — and the single view only
looked special because it answered both the same way. They are separated: `?gui=0` still means "a
grid cell", while the MCP decision reads `attachGuiMcp || isWorkspaceCwd(cwd)`. A terminal started
in the grid at the workspace is now all but the same thing as running the single view was. A cell in
a project directory is unchanged and loads its own MCP config.

**A chat started from a collection arrives with that collection already on the Canvas (#1186).**
You were looking at something when you started the chat, and that is the context; there is no
reason to blank it for the round trip until the agent calls `presentCollection`. The target is read
from the seed prompt rather than the route, because the route is already gone by the time the spawn
resolves — and the prompt travels with the chat.

**Sessions the server started while nothing was open are adopted by the grid (#1189).** An agent
calling `spawnBackgroundChat`, a scheduled task firing at 3am, the phone — three ways a *visible*
chat starts with no tab open. They used to land in the chat sidebar, which no longer exists. The
server marks them, and the next grid to load picks them up as cells.

**Full-screen surfaces open over the grid instead of replacing it (#1193).** Every overlay is
route-driven, so opening one left `/terminals` and the grid came off screen — with the single view
mounting behind it. The grid is now the view underneath, which is what let the view behind it be
deleted at all.

**Background workers are findable, and ungrouped tools stopped being hidden (#1188).** A truly
background chat has no cell and no bold row, so the launcher's session list is where it is found:
it is labelled `background`, and one that **ended without finishing a turn** is labelled `● failed`
— the only thing here nobody was ever told about, since it ran invisibly and pulled no attention on
the way out. Separately, `narrowedTools` used "is this a grid cell?" as a stand-in for "does it have
only what its directory registered?", which stopped being true once an adopted chat reported tool
groups and a workspace cell got the whole GUI MCP; an ungrouped tool such as `spawnBackgroundChat`
was dropped from cells that could call it.

### One worktree, one session (#1207, #1208)

A worktree is tied to a branch, so a second agent in it is not isolation — it is two agents editing
one working tree. The launcher's worktree rows are now three-valued: **start** one when the worktree
has none, **resume** the one it has, and **refuse** (`in use`) when that session is open somewhere.

**The refusal follows the directory, not the row.** The same worktree pasted into the working
directory field or picked from a recent-dir chip will not launch either, and the **server** refuses
the spawn whichever client asks — so a path spelled another way (a trailing slash, a symlink) does
not slip past. The limit is on **agents**: Claude, Codex or Antigravity, including an **OR LAUNCH**
command that runs one of them. A Shell, and a launcher running anything else, stays free — a
worktree an agent is working in is exactly where you want `yarn dev` or `lazygit`.

**"Open somewhere" is now the server's answer.** The launcher used to decide it from the current
page's own grid, which is blind to a second browser tab and to a second `mulmoterminal` process on
the same machine — the two ways a running session got taken over with nothing warning first. The
server answers from its own PTY table plus one `tmux list-clients` call.

**What you lose:** the resume list used to let you confirm your way past `● open` and take a session
over, detaching whoever had it. It now refuses instead. Close it where it is open, then resume it
here.

### Google Calendar collections actually sync (#1191, #1203, #1205)

MulmoTerminal never registered the Google Calendar sync task, so a collection that declared
`googleCalendar` had neither its **pull** nor its **autoPush** run. If you also ran MulmoClaude on
the same workspace, that host did it — which made this "works for people running both, silently
does nothing for MulmoTerminal alone". The task is registered now.

`@mulmoclaude/core` went to 1.12.0 for the prerequisite: a per-calendar `lastSyncedAt` in the
workspace, so `syncDueCalendarCollections` really does only the due ones rather than all of them.

### A cell tells you its PR merged, and offers to tidy up (#1026, #1185)

The pieces for cleaning up a worktree were already there; what was missing was anything that said
the PR had merged, so the worktree and its session sat until somebody noticed. A merged worktree
cell now says so in its header, and the button opens the **existing keep / remove confirmation** —
no new destructive path, and the same guards on unsaved and unpushed work as before. It shows only
on worktree cells (an ordinary cell has no room to clean up), has no default action, and the ×
dismisses it per PR number rather than forever.

### A scheduled task's chat is a background worker (#1196)

A task the scheduler runs — the dev worklog, or anything else you have configured — now behaves
like every other session nobody started by hand: it sits behind the **Background** filter rather
than among your chats, never renders bold, and **takes no grid cell**.

It was already half of one. Scheduled sessions have always been put on the background retention,
whose whole reason is that nobody is waiting for them to finish; only the chat list still called
them yours. The two agree now.

The grid part is the one you would have noticed: a visible spawn is adopted as a cell the next time
the grid loads, so an hourly task meant a cell per firing, indefinitely, without anyone asking for
a terminal.

**A failed one still tells you.** Being quiet is right while it works and wrong when it dies, so a
scheduled task that ends without completing a turn is recorded and shows as `● failed` in the
launcher's session list — the same signal a hidden `spawnBackgroundChat` gets. Turn the sound on
under Settings → Notifications if you want to hear it.

**Web Push still fires for it.** Being quiet means out of the chat list and off the grid, not
unreachable: a background session's finished turn normally never reaches the phone, on the
reasoning that it is not a real user task — and a task you configured to run while you are away is
exactly that. If you have push on, a scheduled task notifies as before.

**What you lose:** a scheduled task's session no longer goes bold/unread in the chat list when it
finishes. If you were watching for that, look under the Background filter, in the launcher's list
for the workspace — or turn push on.

### The Docker sandbox is removed (#1194)

`MULMOTERMINAL_SANDBOX` and its three companion variables — `MULMOTERMINAL_SANDBOX_IMAGE`,
`SANDBOX_MOUNT_CONFIGS`, `SANDBOX_SSH_AGENT_FORWARD` — no longer do anything, and
`Dockerfile.sandbox` is gone. **Setting them is now silently ignored rather than an error**, so an
existing `.env` keeps working; the session simply runs on the host, which is what it already did
whenever Docker was unavailable.

**If you ever ran it**, startup now cleans up after it once: the `~/.mulmoterminal/sandbox`
directory (which held an exported Keychain credential per session) and any `mulmoterminal-<id>`
container still running with your workspace mounted. Both had only one deleter and it went with the
feature. If you never turned the sandbox on, nothing runs — not even a `docker` call.

It was opt-in, macOS-only, and only ever wrapped the single-view session — which this same release
removes. Keeping the sandbox would have meant porting it to the grid, which is the opposite of the
point: it existed to contain ONE interactive session, and the grid runs many.

Nothing else changes. With the flag unset — the default, and how it shipped — every session already
took the host path this now takes unconditionally.

### Fixes

- **A chat started from the Collection UI sat about ten seconds before its prompt appeared**
  (#1206). The prompt is typed into Claude's input box rather than passed as an argument (a long
  one overflows tmux's command-length limit), and the code waited for a readiness marker that never
  painted — for two reasons. The marker string was stale (`shift+tab to cycle` returns zero hits in
  the Claude Code 2.1.220 binary), and it was matched against raw PTY bytes, where a TUI redraws by
  positioning the cursor between words so the characters never arrive adjacent. Every spawn fell
  through to the 6-second quiet fallback. Markers are now matched against a squashed form of the
  stream, with escapes and whitespace removed.
- **A session started from the phone did not appear on the host until you forced a route change**
  (#1204). The server marked it for adoption and the grid only adopted on *arriving* at
  `/terminals` — which never happens while you are already sitting there. It now adopts on the push
  as well.

### Internal

- `@mulmoclaude/core` to **1.11.0** and then **1.12.0**, with five other dependencies refreshed
  alongside (#1190, #1203). 1.11.0 added two required fields to the calendar public types, which
  four spec fixtures had to follow; 1.12.0 needed no source change at all.
- The sandboxed-view **CDN allowlist** is imported from core instead of hand-maintained here
  (#1192). That list decides the `Content-Security-Policy` for every LLM-generated HTML this host
  serves, core declares itself its owner, and MulmoTerminal was the one host not following the
  declaration. The served headers were measured byte-identical before and after.

### Documentation

- **An FAQ page, in both languages** (#1209) — 21 questions each, written from four user
  interviews and the questions people actually ask before trying it: how it compares to VS Code,
  Cursor, tmux panes, Claude Squad and Conductor; whether existing Claude Code sessions carry over;
  Windows; token cost. Every factual answer was checked against the implementation.
- **"Open an issue, not a pull request" is reachable from the front door** (#1199). The policy was
  complete in `CONTRIBUTING.md` and enforced by a workflow, but the only things pointing at it were
  the changelog and a dated guide snapshot — so someone who read the README and wanted to help had
  no way to learn it before their PR was auto-closed.
- The living guide and README caught up with this release: the single view, the session sidebar and
  the resume-list confirmation are gone from them, and the GUI panel is documented where it now is.

## mulmoterminal@3.0.0 — 2026-07-31

> **Setup guide:** [Start from the issue](https://receptron.github.io/mulmoterminal/guide/en/v3.0.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v3.0.0.html))

The **PRs & Issues** view stops being somewhere to read and becomes somewhere to start. One button
on an issue row cuts a worktree for that issue and opens Claude in it with the issue already in the
input box. Three PRs build that, in the order the pieces have to exist.

**There are no breaking changes.** The major version marks the milestone, not a migration: no config
key is required, nothing moved, and an existing setup keeps working untouched.

### The app now knows that work starts from an issue (#1026)

Until now every part of this was arranged around *directories*, and the connection back to the issue
was re-derived by guesswork at each step — which meant that when a guess missed, nothing happened
and nothing said so.

**Anchor the worktree to its issue (#1171, #1174).** A worktree started from an issue gets an
`issue/<number>-<slug>` branch. The number in the name is what everything downstream reads: the
⧉ Open PR button puts `Fixes #<number>` in the PR body, and the work-item chip, the issue work
comment and the merge-time auto-close (#979) all use the same number instead of inferring one. The
branch the launcher creates for a hand-typed task is unchanged (`agent/<slug>`).

Two defects found while building it, both fixed here:

- The managed worktree's directory name stripped the literal prefix `agent/`, so any other prefix
  would have nested a level below the managed root — created without error and visible nowhere.
- The new branch forked from the **local** base. Several clones of one repo commonly run side by
  side and only the one being worked in gets pulled, so the work started on however old that clone
  happened to be. Measured on this repo: a clone reported `HEAD..origin/main = 0` before a fetch and
  `20` after. An issue-started worktree now fetches and forks from `origin/<base>` — unless the
  local base already *contains* the remote, in which case it wins, because it is then a superset and
  dropping unpushed commits would be a different silent loss.

**Answer which local clone a repo has (#1172, #1177).** `GET /api/repo-dirs` reverses the dir → repo
resolution the app already did: given `owner/repo`, which of the saved directories clone it, ordered
by each one's `orderPriority` then by path, and which one was chosen. The candidates are derived from
`cwdPresets` rather than a second hand-kept list, so adding a clone needs no second edit. Only the
*choice* is stored (`repoDirs`), and it is dropped on read if it no longer names a clone of that
repo — a directory that was deleted or repointed would otherwise send work into the wrong tree,
invisibly.

`prRepos` stays a hand-typed list. Deriving it from the clones would have added repos that are
cloned but deliberately not watched, and removed watched repos with no clone here — both of which
happen in a real setup.

**Start from the row (#1173, #1180).** The issue row's ▶ reads the issue, cuts its worktree and
spawns a Claude session in it seeded with the issue as an editable **draft** — typed into the input
box, never submitted. The body was written by whoever opened the issue, so the Enter belongs to
whoever is about to run it, and the seed goes through the same control-byte stripping that protects
the collection plugin's spawns. A repo with several clones asks once and remembers; a repo with no
clone here disables the button and says why. `dir` arrives from the browser but is checked against
the clones the server itself resolved for that repo, so a request cannot start an agent in an
arbitrary directory.

### A draft could be typed before there was anywhere to put it (#1173)

Seeding a session with a prompt has existed since #548, but every caller spawned into a warm,
already-trusted working directory. Spawning into a worktree created moments earlier broke it, and
the failure was silent: the session came up with an empty input box, indistinguishable from the
feature not existing.

The drift fallback fired **6 seconds after the spawn**. In a fresh worktree claude needs longer than
that to reach any input box, so the fallback pasted into a half-drawn screen and marked itself done
— the text was gone before there was anywhere to put it. It now waits for the output stream to go
**quiet**, re-armed by each burst, which is the shape `attachCodexAutoRun` has always used for an
agent with no readiness marker to wait on.

Two things found alongside it. A directory claude has not seen opens on its **trust dialog**, which
is itself a quiet screen — so quiet alone would paste into the dialog and lose the text; the dialog
gets a much longer window instead. And `draftReadyMarker` (`/shift\+tab to cycle/`) is
**mode-dependent** in Claude Code v2.1.220 — a manual-mode status line reads `? for shortcuts` and
never matches at all, so the marker is now the fast path rather than the only path.

None of this was visible to the test suite, which passed throughout. It took reading the real
terminal with `tmux capture-pane`.

### Park a terminal you do not need to watch (#992, #1165)

A moon button in the cell header dims that terminal — in the tiles, the filmstrip thumbnails and the
cockpit roster row — and stops its working dot pulsing. The session, its connection and its history
are untouched, and the state survives a reload.

The workaround before this was to type `/clear` in the cell you wanted quiet: the header text falls
back through `memo > aiTitle > lastPrompt > session id`, so clearing made it drop to the id and the
cell *looked* empty. Losing the history was not a side effect of that trick — it was its whole
mechanism.

Two safety rules. A cell **waiting for permission never parks**, because missing a permission prompt
because you parked it is an accident, not less noise. And a parked cell that **finishes its turn
stays parked**, since a parked agent finishing is the expected outcome rather than a reason to
resurface. Typing into the terminal wakes it; enlarging does not, because enlarging is how you read
a cell without waking it.

### Fixes

**An enlarged cell rendered at its parked width, permanently (#1178, #1179).** Measured at ~131
columns against xterm's ~237 — the cell's PTY was frozen at the size it had while parked. `Terminal.vue`'s
`onUnmounted` passed `terminalRef.value`, but Vue nulls a template ref **before** that hook runs
(now pinned by a test), so `detach`'s "a newer attach already owns this slot" guard never fired and
every unmount cleared `attachedEl` unconditionally. `fit()` returns early without it, so the cell
stopped fitting, stopped sending resizes and stopped refreshing — the PTY kept its last size while
the browser drew the new one. Reloading fixed it because a new mount re-attached. Same place as the
second unexplained case in #957.

**Hovering a `done` roster row turned it white (#1168, #1169).** The cockpit roster used a lightness
filter for hover, which pushed `done` to `#ffffff` and erased the green state colour. It now mixes
more of the same state colour instead, so the hue holds in every theme — `done` goes `#edfaf2` →
`#d7f5e2`, `blocked` `#fef1dd` → `#fde8c4`.

### Internal

**Shared xterm/WebSocket test doubles (#1166, #1175).** `useTerminalConnections.spec.ts` had grown
to 1020 lines against a 600-line limit, and ~150 of those were scaffolding (an xterm `Terminal`
double, three addons, a `FakeWebSocket`) that any split would have had to copy — so silencing one
warning meant breaking DRY. The scaffolding moved to `test/helpers/xtermDouble.ts` and the spec split
by concern into three files, the largest now 376 lines.

**Codex review no longer tries to run the tests (#1176).** The review job has no dependencies
installed, and on a test-only PR Codex tried anyway and left `vitest: not found` in its review — which
reads as "CI is broken" and cost a round trip to disprove. The prompt now says the dependencies are
absent.

**X account on the documentation site (#1170).** The three landing pages now introduce
[@SingularitySoci](https://x.com/SingularitySoci) and ask for a follow, matching how the README
already does it.

## mulmoterminal@2.9.1 — 2026-07-31

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.9.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.9.1.html))

A fix-only release, both fixes in the **rate-limit readout**. A user running Claude and Codex
together reported that Codex usage never appeared and that Claude's 5h window had no data. Both
halves of that report turn out to be one display bug, plus a second bug that keeps the check stuck.

### The figure beside `claude usage n/a` was Codex's, drawn with no mark (#1161, #1162)

`claude usage n/a | 7d 71%` — that `71%` was **Codex's** seven-day window. The note only appears
when Claude has no window to show, so the neighbouring number cannot be Claude's; but the mark that
says which tool a set of figures belongs to was drawn only when **both** tools reported numbers,
which is exactly what the note rules out. In the one case where the mark was needed it was
structurally guaranteed to be absent, and the line read as "Claude's 7d is 71%, only the 5h is
missing".

The note and the marks are now decided by a single `rateLimitReadout()` that returns both, so a
caller cannot derive them separately and reintroduce the same mismatch. A row with only one tool on
it still gets no mark.

Also confirmed while investigating: current Codex reports a **7d window only**, no 5h, across every
rollout on disk. That is upstream behaviour and was not changed.

### A status line from before the first API response was read as "API-key billing" (#1161, #1162)

Claude Code emits its first status line before the session's first API response, and at that point
`rate_limits` does not exist yet. The store took that window-less report as proof the account has no
windows — which it surfaces as API-key billing — and counted the probe as *answered*.

So when a probe did not finish (trust prompt, slow start, expired login, already rate-limited), the
tooltip explained the missing figures with the **wrong reason**, the failure was never counted, and
the retry stayed pinned to the flat one-hour schedule for `no-windows` instead of the exponential
backoff for a check that got no answer. Every attempt repeated the same path, so the readout stayed
`n/a` indefinitely.

`hadApiResponse()` now distinguishes the two using `cost.total_api_duration_ms` (measured against
Claude Code 2.1.220 on a real PTY: `0` with no `rate_limits` before the response, `2769` with both
windows after). A pre-response status line moves neither the state nor `lastStatusLineAt_ms`, so a
probe that dies quietly lands on the correct `no-report` backoff. Where the field is missing or
unreadable the answer falls back to `false` — concluding nothing from an absent window — because a
wrong `false` only slows a retry, while a wrong `true` is this bug again.

`report(agent, …)` was split into `reportCodex` / `reportClaudeStatus` so no argument can route
around the Claude-side check.

### Also in this release

- A launch plan for the project was added under `plans/` (#1159). Nothing user-facing.

## mulmoterminal@2.9.0 — 2026-07-31

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.9.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.9.0.html))

A release about **whose turn it is**. Three panels list your sessions — the cockpit roster, the
sidebar and the tab bar — and all three used to say "this one needs you" the same way whether the
agent was **stuck on a permission prompt** or had merely **finished and gone unread**. Those are now
told apart everywhere, by colour. The attention beep also stopped losing notifications while the
browser had audio blocked, and an Antigravity conversation now survives a server restart.

### A row waiting on YOU now looks different from one that just finished (#1131, #1139)

The distinction already existed inside the app — `waiting` is set by two different Claude hooks, a
`Notification` (permission or question) and a `Stop` (turn ended) — but only the grid cells drew
them differently. Every list flattened them.

**In the cockpit roster** (the list beside a zoomed cell), a blocked row now carries an amber ring, an
amber leading line and a faint amber tint, and **blinks**; a finished-unread row carries a thin green
ring and does not move. `working` and `idle` are unchanged, and **the row you are looking at is
exempt** — the zoomed row keeps its blue leading edge and never joins in. Settings gets a **Waiting
rows** checkbox (default on); turning it off keeps the colours and stops only the motion.
`prefers-reduced-motion` suppresses the blink regardless of the setting.

**In the sidebar and the tab bar**, the same split arrives as a dot in the slot the spinner uses:
amber for *Waiting for you*, green for *Finished — unread*. Before this the sidebar showed **bold and
nothing else** for both, and the tab bar showed one red dot for both — and `--err-strong` red is too
strong a word for a turn that simply ended. Bold stays on both kinds, because bold means "your
attention", which is also exactly the population of the Unread chip; **the colour is what says which
kind**. There is no blink here and no setting for one: these two panels are always on screen, so
constant motion in them would be far more tiring than in the roster.

The rule that decides the four states moved to one place (`src/components/attentionStatus.ts`,
`activityStatus()`), so the three panels cannot drift apart again.

### Notification sounds are no longer lost while the browser has audio blocked (#1152)

A browser will not play sound before you interact with the page — that part is Chrome's autoplay
policy and no app can opt out. Three things around it were ours, and were wrong:

- **Nothing was held.** While an `AudioContext` is suspended its `currentTime` is frozen at 0, but
  beeps were still being scheduled at `currentTime + …`. Every notification in the silent window
  piled up at time 0 and they all fired **together** on the first click. Measured in Chromium: two
  beeps scheduled a second apart both ended at `0.181`. So "the sound never came back" was really
  "they all arrived at once, on top of the test beep". Nothing is scheduled while the context is not
  running now; the most recent one is held and played **once** on resume.
- **The toolbar lied.** It read `soundEnabled` only, so it said *Attention sound on* while the
  browser was refusing to play anything. There is now a third state that says blocked, and clicking
  anywhere enables it.
- **You could not tell what you missed.** A session whose notification could not be announced now
  carries an unacknowledged ring on its status dot — including one that was already `waiting` when
  the page loaded, which never beeps because the first reading is the baseline.

### An Antigravity conversation survives a server restart (#1096)

`agy` mints its own conversation id and prints it nowhere readable, so MulmoTerminal watches its
brain directory and claims the new conversation after the spawn. That mapping lived only in memory:
restart the server and the conversation was still on disk with nothing pointing at it. It is now
appended to `~/.mulmoterminal/antigravity-conversations.jsonl` and read back at boot, so a cold
reconnect can still run `agy --conversation <id>`. The guard that refuses to resume an id no
conversation matches is unchanged, so a damaged log costs you a resume rather than opening the wrong
conversation.

Session rows also stopped hard-coding `codex` as the only badge — `Session.agent` is a proper
`TerminalAgent` and the badge wording lives in one place, so Antigravity rows can say what they are.

### Fixes

- **Windows: a folder with a non-ASCII name opened the wrong directory (#1146).** The 📁 picker's
  PowerShell writes piped output in the OEM code page (CP932 on Japanese Windows), while we decoded
  it as UTF-8. The ASCII `C:\` prefix survived, so the mangled path passed the absolute-path check
  and the terminal silently opened in the default workspace instead. Both pickers now force UTF-8
  output. This was never CJK-specific — 中文, 한국어, Cyrillic and `café` all broke the same way, and
  the tests cover all of them.
- **A cwd that cannot be resolved is no longer swapped for the default workspace in silence
  (#1151).** `resolveWorkspace` collapsed "no `?cwd=` given" and "a `?cwd=` that does not exist" into
  the same answer, which is what turned the bug above into "it just opened somewhere else". The
  request now reports `default` / `resolved` / `unusable` separately, so a named directory that
  cannot be used says so.
- **Slash commands can be sent from the phone on `esc-cr` hosts (#1142).** While the cursor sits at
  the end of a `/command` or `@path`, Claude Code's TUI keeps its completion menu open and runs in
  the `Autocomplete` key context, where `escape` dismisses the menu — so the `ESC CR` submit never
  arrives as one Alt+Enter. The fix ends such a line so no menu is open when Enter lands, and it is
  applied to **all three** paths that type text and submit it, because the browser's own Skill menu
  had the same dead end.
- **`initialPrompt` is submitted on `esc-cr` hosts (#1148).** The server-side draft injection had
  `"\r"` hard-coded, which on those hosts is a newline rather than a submit. The reported repro (a
  Skill launch button, i.e. `/<slug>`) needed the completion-menu fix above as well.
- **A duplicate `handlers.ts` left behind by the split in #1124 was removed.** Both the old 311-line
  file and its 14 replacements were on main for a while.

### Internal

A large tidy-up wave, all behaviour-preserving. `SettingsModal.vue` (907 lines) became one component
per section with a 147-line shell; `remoteHost/handlers.ts` (311 lines) became 14 files named after
their MulmoClaude counterparts; the empty-cell launch form came out of `TerminalCell.vue`, taking it
from 2020 lines to 1355; `CommandCell` and `LauncherCell` now share `CellShell`; the wiki's page body
and lint report render through one `WikiProse` component; component `<style>` blocks went from 8 to
1; `jscpd` duplicate-code alerts went from 9 to 2; `as unknown as JsonObject` double casts went from
14 to 3 by using core's `toJsonObject`; unused exports are at zero. Two guardrails were added so
these do not silently return: an ESLint `max-lines` error at 600 for product code, and the dead-code
scan now fails the build on unused files rather than reporting them.

## mulmoterminal@2.8.0 — 2026-07-30

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.8.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.8.0.html))

A feature release. **Antigravity joins Claude and Codex as a third agent**, an empty cell can open
your own shell with nothing installed and nothing configured, and a screenshot pastes straight into
the terminal. The fix worth upgrading for is the terminal that came back with its **right side and
bottom blank** and stayed that way through a reload.

### Antigravity (`agy`) is a third first-class agent (#1095, part of #236)

Antigravity now has everything Claude and Codex have: its own WebSocket (`/ws/antigravity`),
conversation resume across a reload, the GUI panel over MCP, and a place in every agent picker — the
single view, grid cells, the sidebar and tab bar, and the Collections browser. Spawned as `agy`, with
`ANTIGRAVITY_BIN` / `ANTIGRAVITY_MODEL` / `ANTIGRAVITY_HOME` to override. Like Codex it mints its own
conversation id, so a watcher over `~/.gemini/antigravity-cli/brain/` claims the new conversation
directory — attributed only when unambiguous — which is what lets a cold reconnect run
`agy --conversation <id>`.

**The GUI MCP registration works differently**, because `agy` takes no MCP flag: it reads its servers
from a file, and the only project-scoped file it reads is `.agents/mcp_config.json`, which is per
**directory** and shared by every session running there. So the registration is written from the
directory's Canvas switches (the same switches Claude's cells read — `infra/gui-mcp-registration.ts`
stays the only registry) and rewritten whenever a switch flips or an agy session starts. The tool
group rides the entry's own `env` because it is a property of the directory; the **session id is
not**, so it is never written to disk — it reaches the bridge through the spawned process's
environment only. Servers in that file that MulmoTerminal did not write are left alone, the file is
removed once no group is on, and it is kept out of your `git status` via `.git/info/exclude` rather
than your `.gitignore` — the same reasoning as `claude mcp add -s local`.

### Tool Call History works for Codex and Antigravity (#1101)

The tools pane's **Tool Call History** had exactly one writer: `POST /api/hook`, driven by the
`Pre/PostToolUse` settings that only `claude` carries. Codex has no hook mechanism and neither does
agy, so for those two the history stayed empty however much they did — while **Available Tools**
directly above it filled up normally, because that half comes from broker registration. Half-alive
reads as broken rather than as missing.

The broker is the one place their work reaches us: every GUI tool call arrives at
`/api/mcp/:sessionId`. It now records start and end around the dispatch, and the existing store,
channel and pane render it unchanged. A **refused** tool (one outside the URL's group) is recorded as
failed — precisely what someone reading the history is looking for — and a failed dispatch closes its
entry rather than leaving `running…` for the life of the session. Recording is fire-and-forget: an
agent waiting on `presentDocument` must not also wait on our history write.

This is a **partial** history — their Bash, their edits and their other MCP servers never touch us —
so the pane says which kind it is showing, computed from the same predicate as the gate, so the
disclaimer and the history can never disagree. Claude keeps using hooks; recording it in the broker
too would list every GUI call twice, and not as duplicates anything could collapse.

### Paste a screenshot into the terminal (#939, closes #938)

Pasting an image into a terminal saves it to that session's drop directory and inserts the **absolute
path** at the cursor (it does not send). It works in **every** browser including Chrome, because the
clipboard carries the bytes and no browser has to disclose a path. Pasting text is unchanged — it
goes to xterm as before.

No new route and no new store: the upload goes through `POST /api/session/:id/drop` from 2.7.0
(#1055), since a clipboard image is a `File` without a path, which is exactly what that route already
takes. The size cap (110 MiB), the destination, the `--add-dir` grant and the cleanup are all
**identical to a drop**. The paste is intercepted in the capture phase only when there is a savable
image **and** no `text/plain` — so copying from a web page, which stacks HTML and an image together,
still pastes as text.

Two related fixes came with it: paste no longer goes dead on **Windows + Chrome**, and the inserted
text now ends with a **space** — pasting twice in a row used to produce `path1path2`, one word
pointing at neither file. That last one also affects drag-and-drop and the file button, by design.

### Settings launches the skill that writes each setting (#1113, closes #1111)

Settings only ever shows the settings it *has* a control for, so anything configured by file reads as
**something the app cannot do**. Theme offered four fixed choices with no hint that `themes` can add
more; Keyboard shortcuts was read-only, with `/mulmoterminal-keys` mentioned in body text; Directory
settings displayed keys the validator had **dropped** without connecting you to the way to fix them.

Four sections gained a full-width button, and `-dirs`' existing one moved onto the same path: Theme →
`mulmoterminal-theme`, Directory appearance → `mulmoterminal-dirs`, Directory settings →
`mulmoterminal-config` (audit), Notification sounds → `mulmoterminal-notify`, Keyboard shortcuts →
`mulmoterminal-keys`. The emit is now `launch-skill(skill: BundledSkillName)` rather than one event
per skill, so adding a button needs no change in the shell.

Pressing one **from the grid no longer throws you into the single view** — the rule is symmetrical
now: you get a cell in the screen you pressed from. When the grid is full (81 cells) the spawned chat
is shown in the single view instead of being silently dropped, decided from `insertCellAfter`'s own
return value rather than a count taken beforehand.

### The config skills split into a router and six writers (#1104, closes #1103)

`mulmoterminal-config` was one 558-line, 31,668-character skill, so wanting to change a colour loaded
all of it, and a single 1,590-character `description` had to win every trigger — which meant it was
the only one that ever could. It is now a **router plus six writers**: `-dirs` (per-directory colours,
`orderPriority`, name, font size), `-theme` (global custom colour schemes), `-header` (buttons and
chips, global and per-directory, with the merge rules), `-keys` (`keymap`, `send`, `copyOnSelect`,
`terminalSubmit`), `-model` (providers, per-directory provider/model), `-notify` (`soundKinds`,
`sounds`, `pushKinds`). The router keeps the audit — reading your real config and naming the keys
validation dropped.

A single read is now at most 12,934 characters. It also picked up settings that are in real use and
had **not one line** in the old skill: `themes`, global `buttons` / `chips`, and `soundKinds` /
`sounds`.

### Launcher chips sit in `orderPriority` order (#1098, closes #1097)

The launcher's directory chips were drawn in `cwdPresets` order, and that array is **MRU** — every
launch moves an entry to the front, so the row rearranged itself constantly and no chip could be
found by position. They now sort by each directory's `orderPriority` ascending, the rule the grid
already uses, so **the side menu and the chips agree**. A directory without one keeps today's
behaviour: after the ranked ones, relative order as stored.

Display order only — the stored `cwdPresets` stays MRU, because `recordPreset`'s "skip the write if
it is already first" and `sanitizePresets`' dedupe both depend on that. `UNSET_PRIORITY` /
`cellPriority` moved out of `gridTabs.ts` into `src/components/dirPriorityOrder.ts` so both readers
share one rule.

### An empty cell can open your own shell, with nothing to configure (#1115, closes #1114)

The launch row in an empty cell is now **Claude | Codex | Antigravity | Shell**. Pick Shell and the
existing "Working directory + ▶" starts your OS default shell (`$SHELL`, else `/bin/sh`) there. No
setting, no launcher entry, no install.

Every part of this already existed — `/ws/launch?shell=1`, `DEFAULT_LAUNCH_CMD`, `CellLauncher`'s
`{ shell: true }` — and a shell could be opened by shortcut, from a running cell's header, and from
the phone. The **one** screen it could not be opened from was an empty cell, which is the first
screen a new user sees. The model picker, the MCP toggles and the worktree box hide when Shell is
selected, since a shell has none of them.

### A terminal blank on its right and bottom, that a reload did not fix (#1116, for #957)

Reported as "it goes like this and does not come back": text wrapping at about 77 columns inside a
terminal about 136 columns wide, the rest of every line and the bottom rows empty. Measured from the
screenshot, that is not a redraw that was missed — **tmux's window really was that size**. Which is
why reloading did nothing: reattaching sends `term.resize()`, the kernel raises SIGWINCH **only when
the size actually changes**, and every recovery path we had could do no more than re-send the size
the PTY already had. Once the window drifted out of step with the client there was no path back.

After a resize settles (250 ms debounce, one probe per burst), the server now asks tmux for the
window size and compares it with the client's. On a mismatch it shrinks the PTY by one row and puts
it back 50 ms later — a **real** size change, and the only one of three candidate repairs that was
measured to work against a live desync. A probe that cannot be answered is treated as **no**
mismatch, since a repair resizes a live session and must not act on an unreadable answer, and a gap
the nudge cannot close is not retried forever. `status off` is now applied to live sessions too, not
just via the conf: a status line eats a row, which would make every comparison read as a permanent
mismatch.

This is a **countermeasure, not a root-cause fix** — the only mechanism reproduced in the lab is a
second client attaching to the same session — so #957 stays open. The repair does not depend on the
mechanism.

### The screen is redrawn after a reattach (#1099, for #1073)

Coming back from a background tab could leave the terminal scrambled: text from different moments
interleaved character by character, the bottom half empty. The replay is a **diff stream**, not a
screen — `entry.buffer` is the trailing 1 MiB of tmux output, so a fresh terminal only reconstructs
the cells that **changed inside that window**, and in a TUI that is the normal state, not an edge
case: Claude Code draws a conversation line once and never touches it again while spending megabytes
rewriting one status row.

Two things used to hide this, and neither holds any more: a PTY resize forced tmux to redraw
everything (but reattaching at the **same** size sends nothing), and the normal buffer reflows (but
the **alternate** buffer does not). So after a reattach the server now asks tmux to repaint the whole
pane (`list-clients` → `refresh-client`), on the first `resize` frame after the reattach — that frame
is what carries the client's settled geometry, and the client always sends one on `onopen`.

### `GET /api/remote-host/status` and `/api/google/status` stop returning 403 (#1100, closes #1094)

With `MULMOTERMINAL_HOST=0.0.0.0` and `MULMOTERMINAL_ALLOWED_ORIGINS` set, a browser on the LAN could
load the page, run terminals and POST — but those **two GETs** returned 403 forever. The exclusion
that keeps safe methods from being origin-checked lived **only in the middleware**, and a route with
its own guard calls the predicate directly, so it never saw it. Browsers do not send `Origin` on a
same-origin GET, so a guard sitting on a GET has nothing to do but reject an honest page. The only
thing special about those two was that they were GETs; the other ten happened to be POSTs.

`requestOriginAllowed(req, isAllowedOrigin)` now lives in `same-origin-guard.ts`, all twelve Express
guards go through it, and `sameOriginGuard` itself calls the same function — one expression of the
rule. Behaviour changes for those two GETs only. This is also the shape the reference host uses:
MulmoClaude's `csrfVerdict` returns `ALLOW` for safe methods before looking at origin or peer.

### A running launcher chip is visible again, whatever colour the directory is (#1107, closes #1106)

Two independent facts were using the **same channel at the same strength**: which directory a chip is
(configured colour, border 55% / wash 14%) and whether a session is running there (blue, border 55% /
wash 14%). That read correctly only while few directories were coloured — and #1103's
`mulmoterminal-dirs` skill made colouring all of them a one-step job. Then a tint meant nothing, a
blue-ish directory looked running while idle, and the 6px dot that was the only distinct marker
disappeared on a blue chip.

One meaning per channel now: **hue on the leading stripe** says which directory, **background,
border and a pulse** say running. An idle chip has no background whatever its colour, and the stripe
carries the colour (8px, replacing the dot). `motion-reduce` drops the pulse — background, border and
dot still say running, so the signal is redundant rather than resting on animation.

### Your session note reaches the cockpit roster and the phone (#1108, #1112, closes #1105, #1110)

The note added in 2.7.0 was missing from **the cockpit roster** when a cell is zoomed: the server was
returning `memo` from `GET /api/session/:id` and the client's `mergeSessionMeta()` was dropping it. It
now sits above the roster row's summary. The cell header and the sidebar were already right.

On the phone it was the mirror image — the note named the session in the **list** but the opened
session's header fell back to the AI summary. `getTerminalScreen`'s response gained `memo?: string`,
fed from the same store. It is an **addition** to the wire shape and changes no existing field, so a
session with no note produces a byte-identical response. It appears on the phone once
receptron/mulmoserver#122 ships; shipping this side first is safe because the phone ignores fields it
was not taught.

### The Windows daily build is green again (#1109)

`test/server/session/pty-spawn-env.spec.ts` passed a literal `"/tmp"` as cwd. Since #1078 `ptySpawn`
stats the cwd before spawning and refuses a directory that does not exist, so on Windows — where
`/tmp` is not a directory — it raised `SpawnCwdError`. macOS and Linux CI stayed green, and only the
Windows daily job saw it. Now `process.cwd()`, which is a directory on every platform. Test-only; the
product code was correct.

### Docs (#1092, #1093, #1102, #1117)

- **One searchable line** across README, npm and the docs site (#1093). The npm description still
  described v1 (no parallelism, no Codex) and the keyword list was missing `codex`; the repo's
  GitHub description, topics and homepage were **empty** and are now set. The line — "Run multiple
  Claude Code and Codex sessions in parallel — a browser terminal grid that shows which agent needs
  you" — is built from vocabulary four interviewed users and two unsolicited posts actually used.
- **Update announcements** now have a route from the README and both guides (#1092): new releases and
  features are posted **in Japanese** on X by [Singularity Society](https://x.com/SingularitySoci).
  The English guide says so explicitly, so nobody follows the link expecting English.
- **Four environment variables that exist and were documented nowhere** (#1102), found by diffing
  what the code reads from `process.env` against what the docs mention: added to the README and both
  guides. Also fixed a `MULMOTERMINAL_HOME` row in the Japanese guide that had been orphaned below
  the table it belongs to.
- **2.7.0's setup guide got its screenshots** (#1117, closes #1090): the session note beside a cell
  header that does not make it taller, and a zoomed cell's divider mid-drag. The prose is unchanged —
  that page stays the snapshot it was written as — and the placeholder "Screenshots" section is gone.

## mulmoterminal@2.7.0 — 2026-07-29

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.7.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.7.0.html))

A feature release. The headline is that a session can now carry **a note you wrote yourself** — but
the fix worth upgrading for is that a second MulmoTerminal no longer deletes the running one's
sessions.

### A one-line note you write yourself, per session (#1086, closes #1084)

Sessions are named by an AI title, the last prompt, or an id — all answers to *what was said*, none
to **what this one is for**. A pencil beside the header text now takes one line of your own.

It **replaces** the header's existing line instead of adding one, so the header keeps a constant
height; the displaced title moves to the tooltip. Storage is per session id, server-side, in an
append log at `~/.mulmoterminal/session-memos.jsonl`, and is **not** dropped on reap — close the
cell, restart the server, resume that session and the note is back. The same note names the session
in the sidebar, the resume picker, and the roster on the phone.

### Draggable dividers in a zoomed cell (#1083, closes #1077)

Zooming a cell splits it into the terminal plus a column. Both boundaries were fixed width, could
not be changed, and nothing was remembered. They now respond to dragging and to the arrow keys, and
the chosen width survives a reload.

### Dropping a file works in Chrome, and from another machine (#1055, closes #993)

Inserting a dropped file's path only ever worked when the browser handed over a real path — which
**Chrome does not do**, and which is never true over a remote connection. Those cases printed a hint
and stopped. Now the bytes are uploaded to the host, saved, and the saved path is inserted. Where a
real path is available the old behaviour is unchanged: it is used directly, with no upload.

### Background workers moved behind a Background chip (#1067, closes #1060)

Scheduled collection syncs and similar unattended work started sessions that were listed among the
user's own chats. They now sit behind a **Background** chip, leaving the default **All** to
human-started chats. Deliberately a filter rather than a removal, unlike MulmoClaude's
`origin: "system"`: a MulmoTerminal session is a live terminal, not a transcript, so hiding it
entirely would remove the only way to inspect — or stop — it.

### `appendSystemPrompt` turns off the closing-summary instruction (#1069, closes #1062)

Every spawned session carried `--append-system-prompt` with the closing-summary instructions.
Nothing in the app parses the result, so it is now optional. Default remains on; settable globally in
`~/.mulmoterminal/config.json` and per directory in `.mulmoterminal.json`, with the directory
winning. Independent of `prWorkdirFooter` — with both off, no flag is passed at all. A config
without the key behaves exactly as before.

### A second instance no longer deletes the first one's session settings (#1066, closes #1061)

`pruneOrphanSettings` removed session settings whose PTY had no tmux session, on the reasoning that
"a PTY without tmux died with the server that owned it". True of a *previous* lifetime, false of a
*concurrent* one: a second instance cannot see the first one's live PTYs, so every one of those files
read as abandoned. Eight live sessions lost their settings on the machine where this surfaced.

Starting another instance now asks first, **whatever port it was given** — previously the prompt only
appeared when the port clashed, so `--port <free>` started a second one in silence. The clash was
never the problem; the shared `~/.mulmoterminal` is.

### The wheel and TUI clicks survive a reattach (#1089, closes #1073)

In Claude and Codex cells, wheel scrollback and clicking the agent's own UI elements died after any
reattach — reload, sidebar switch, another tab, a dropped WebSocket. `?1049h` (enter alternate
screen) is sent exactly once at pty offset 0 and is therefore never inside the trailing 1 MiB the
server replays, so the client restored into the normal buffer with the wheel/click gate stuck false.

Fixed by asking tmux for the current state and prefixing the replay with the matching DECSET. The
alternative the issue proposed — tracking sticky state by scanning the pty byte stream — was not
taken: tmux is the emulator that already holds this state, which removes both DECRST tracking and
CSI sequences split across chunk boundaries. No client change at all.

### `/clear` stops leaving the previous summary in the roster (#1087, closes #1085)

After `/clear`, the cockpit roster kept showing the pre-clear AI summary and reply: gone for a
moment, back as soon as the next turn ended. `/clear` moves the agent to a new session id and a new
transcript, but the hooks are pinned to MulmoTerminal's own id, so `${mtId}.jsonl` becomes a file
frozen at the moment of the clear.

### Session startup failures are diagnosed, not guessed (#1068, #1082, closes #1063, #1078)

The server caught the spawn exception, discarded it, and returned a fixed "codex is probably not
installed". Measured, that text was right only on Windows; on macOS a missing binary produced a green
`[session ended]` instead — symptom and explanation swapped. The binary is now checked before
spawning, in the environment the PTY will actually receive, and what is found is what is reported.

The server log gained three things (#1082): whether tmux **attached or created** — `tmux
new-session -A` attaches to a live session and runs no command, so a resume never launches the agent
and never reveals a broken PATH, argv or cwd, which is why "resume works, new sessions fail" was not
the clue it looked like; a cwd diagnosis, since macOS runs `chdir` in the child and a deleted
directory becomes `_exit(1)` rather than an exception; and the exit detail itself.

### Scheduled feed refreshes report their failures (#1072, closes #1070)

The feeds engine hands hidden workers a one-shot `onComplete`, and `feedsSpawnWorker` destructured
only `{ message, hidden }` — dropping it. A periodic collection refresh that failed was recorded
nowhere.

### `exactOptionalPropertyTypes` is on across the project (#1053, #1081, closes #1048)

Enabled in all four tsconfigs, so `field?: T` means "the key may be absent" and `{ work: undefined }`
no longer type-checks — the exact shape that emptied the phone's session list in 2.6.0 (#1042). The
runtime guard added then only protected the path toward Firestore; everything else passed the type
checker untouched until now. #1053 fixed the same shape at five sites found by the change.

### The remote-host workarounds moved into @mulmoclaude/core (#1051, #1057, #1075, #1088, closes #1064)

Three files carried here (`firestoreSafeResult.ts`, `resilientRunner.ts`, `presenceProbe.ts`, 421
lines) are now core's, on 1.10.0.

Before that, #1051 taught the local guard to separate a **bug** (an `undefined` where none belongs,
which has to be findable) from a **legitimately absent optional field** (warning about which every
poll teaches everyone to ignore the log), and #1057 fixed two holes a local codex review found and
reproduced: the guard rebuilt `Date`, `Map` and Firestore sentinels from their entries, turning a
valid value into `{}`, and the session-activity publisher wrote to Firestore through a path the
guard never saw.

The outer ring is the one worth naming. It had drifted out of step with core's own listen-retry
window — the local copy called a runner recovered after 60s, while core 1.9.0 waited five minutes
before reporting a dead listener, so the outage clock was reset before it could ever reach the
give-up threshold. A host with a dead credential relaunched forever and never asked the client to
re-authenticate, with the UI reporting "online" throughout.

### CI and tests

- **Windows daily is green again** (#1080, closes #1079): red since `622ada44` on both Node 22.x and
  24.x. Both failures were test-side portability bugs — the product code was correct on Windows —
  but each meant the path was never actually verified there. It is now.
- **Temp-dir path spelling** (#1052, #1056, #1059): `realpathSync` returns 8.3 short names on
  Windows while `realpathSync.native` expands them. The implementation was unified first; #1056 was
  its missing test-side pair, and #1059 swept the remaining 12 specs (of 64 that create a temp dir)
  that actually resolve paths, rather than assuming the rest were fine.
- **jscpd** (#1076, closes #1074): three real duplicates removed, 10 alerts down to 7. The remaining
  seven are call sites of something already shared and are kept deliberately — a wrong abstraction is
  worse than duplication.

### Docs

- The 2.6.0 guide was rewritten for end users (#1054): it had been explaining symptoms in terms of
  the implementation.
- README and both guides quote two third-party articles written about MulmoTerminal unprompted
  (#1050).
- The remaining user-facing `npx mulmoterminal` invocations say `@latest` (#1058).

## mulmoterminal@2.6.0 — 2026-07-29

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.6.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.6.0.html))

The release that stops long sessions from reading as empty ones. A transcript that grew past half a
gigabyte made its own session show no title, no timeline and a cost of $0 — and nothing errored.

### A 585 MB transcript no longer reads as an empty session (#1033, #1034, #1037, #1041, #1043, closes #998)

`fs.readFile(file, "utf8")` throws past ~512 MB **whatever the file contains** — V8's maximum string
length, not a memory limit. Nine read sites took a whole transcript that way and each caught the
error and returned "nothing here", so **the biggest and most-used sessions rendered as the emptiest
ones**: no title, an empty tool timeline, `$0` spent. Measured on a real 585 MB transcript, not
constructed.

Rewritten in five phases, behaviour-preserving at each step, around one shared reader
(`server/infra/jsonl-file.ts`): a bounded tail for "what happened last", a line stream for "scan
everything". Two traps are pinned by tests, because both produced a fix that looked right and was
not:

- **A window must not paraphrase the rule it replaces.** Folding "the newest X" by hand loses the
  fallbacks and cross-record semantics of the original. Each phase feeds the ORIGINAL function a
  smaller window, and a test compares the streamed result against the whole-array result on the same
  records.
- **A window sized by guess is worse than no fix.** 256 KB looked generous and held nine records of
  that transcript — not one complete turn — so the exception disappeared while the screen stayed
  empty, which is indistinguishable from a new session. The tail is 4 MB, measured against the six
  largest transcripts on a working machine.

### The usage probe stops holding a session open, and stops leaving transcripts behind (#1030, #1047, closes #1010)

Two ends of the same hidden Claude session that reads the 5h / 7d windows.

**Its transcripts are gone.** Hiding them from `/api/sessions` was half an answer — `claude --resume`
reads the transcript directory itself, so the file has to go. A probe now deletes its own; the ones
left by older versions are swept **once per workspace**, and that "once" is the point: a probe types
its prompt into the real TUI, so what claude records is byte-for-byte what a person typing the same
thing produces. No field separates them. The window in which a content guess can be wrong is closed
rather than reopened on every boot. The guess itself was measured over 7719 transcripts: "contains
the probe prompt" matched 6 real conversations, one of them 974 messages long; "has exactly one user
message, and it IS the prompt, and no tool was used" matched 85 and nothing else.

**It stops the moment its answer lands.** The status line arrives in seconds; the probe was holding a
live `claude` process for the full 90-second timeout after that, and `probing: true` kept every
browser polling at seconds rather than minutes for the whole of it. Only a report carrying windows
ends it — the status line also fires before the first API response, when there are no windows yet.

**An expired figure is no longer shown as if it were current.** A reading whose reset time has passed
describes a budget that has already rolled over, so it is dropped — and dropping it is what makes the
"why is this missing" note appear. Previously a cached figure suppressed that note, so uninstalling
`claude` left yesterday's percentage on screen saying nothing.

Also in this pass: Codex's rollout tail had silently gone from 256 KB to 4 MB when the shared reader
arrived (0.5 ms → 7.9 ms per poll on a 5.9 MB rollout, on the request path), the rate-limit cache was
written synchronously on every poll even when unchanged, and the probe's status line sent an
`x-mt-session` header that route has never read.

### The editor colours the languages you actually open (#1038)

The Files view opened `.vue` as plain text. The file tree was not at fault — the editor knew three
syntax modes: markdown, JS/TS, JSON. Everything else fell through to `text`, so `.py`, `.rs`, `.css`
and `.yaml` were colourless too. Eleven languages added, including `.vue` / `.svelte` / `.astro`
(HTML), `.py`, `.rs`, `.go`, `.java`, `.sh`, `.sql`, `.xml`, `.yaml`.

### The phone session list works again (#1044, fixes #1042)

A regression from #1017: `work` reached Firestore as `undefined`, and `updateDoc()` rejects the whole
document for that — so the reply carrying the session list was never written and the phone showed
**no sessions at all**, timing out after 30 seconds. Not a missing row: the entire list.

### A host that has gone quiet says so (#1046, fixes #1045)

The Mac's toolbar stayed **Online (green)** while the phone said **offline**, and keeping the tab open
did not fix it — the earlier listener-recovery work (#823 / #825) covered a different path. Presence
is written by a 60-second heartbeat, and when those writes started failing nobody was told. The host
now detects that its own presence has stopped landing and shows offline in red, so the two ends agree.

### Smaller fixes

- **`npx mulmoterminal` is now `npx mulmoterminal@latest` everywhere** in the docs and in `init`'s
  closing hint (#1035, #1036) — without `@latest`, npx can run a cached older copy.
- **Windows CI**: preset paths are resolved before comparison, closing a gap left by #1002 (#1029).
- The editor's syntax highlighting is shown in the guide with a screenshot (#1039).

## mulmoterminal@2.5.3 — 2026-07-28

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.5.3.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.5.3.html))

A background probe stops spending the budget it was measuring, and two opt-in settings arrive: raw
key sequences to the terminal, and a record of what a project already decided.

### The rate-limit probe stops re-firing every 90 seconds (#1019, closes #1011, refs #1010)

The usage gauge reads Claude's windows by starting one hidden session and listening for its status
line. When that session reported nothing, **no attempt was recorded** — so the "our reading is
stale" half of the probe gate stayed true and the next poll started another probe immediately. One
report counted 21 runs in half an hour, each one a real query against the very window the gauge
exists to display.

Four failures were collapsed into one silence, and they want different answers:

| Failure | Before | Now |
|---|---|---|
| API-key billing (no `rate_limits` exists at all) | every 90s, forever | the status line *arriving* counts as an answer; asked again about hourly in case billing changes |
| Unanswered trust prompt / expired login | every 90s | exponential backoff, 90s → 3m → 6m … capped at an hour |
| `claude` not installed | spawn threw instantly, so it retried at the *polling* interval — faster than the timeout | decided before spawning, with a PATH lookup; recovers on its own when `claude` appears, no restart |
| Slow boot, transient | every 90s | backoff, reset on success |

The gauge now **says why** it cannot show Claude's numbers, in the place the figures would be
(`claude usage n/a`, with the reason on hover). Previously "not measured yet" and "cannot be
measured here" were indistinguishable, which is why a runaway loop ran unnoticed for half an hour.

The probe's throwaway sessions also stop appearing in `/api/sessions`: it now passes its own
`--session-id`, shaped so it can be recognised without anything being remembered — a process-memory
set would forget its own sessions across a restart while their transcripts remained on disk.
**Sessions created before upgrading still appear**, in the session list and in `claude --resume`,
because they carry ordinary random ids; cleaning those up stays open as #1010.

Also pulled out of `whisper.ts` on the way: `hasBinary` now lives in `server/infra/has-binary.ts`
and reuses the Windows `.exe` / `.cmd` resolution, which the whisper copy never did.

### Send raw key sequences to the terminal (#1023, closes #1005)

`keymap` gains **`send`** — a binding that puts bytes into the focused terminal instead of running
an app action. It started with wanting `Cmd+→` for end-of-line on a Mac:

```json
{ "keymap": { "send": [{ "key": "Cmd+ArrowRight", "bytes": "\u0005" }] } }
```

`bytes` reaches the PTY verbatim; control characters are written the way JSON writes them, and
nothing re-escapes them. It is a **list** rather than a single field like every other keymap action,
because each binding carries its own payload.

### A record of what a project already decided (#1018, refs #1015)

`decisionDigest` (**off by default**) keeps a Markdown digest of the questions a project's sessions
actually asked a human — the options offered and the answer given — at
`~/.mulmoterminal/decisions/<project>.md`, refreshed at startup and every 6 hours. `GET
/api/decisions/digest?cwd=` serves it, and a bundled **`mulmoterminal-decisions`** skill is what
agents read it through, so a question already settled does not get asked again.

The digest holds **dated facts, never inferred rules** — "this user always picks the recommended
option" reads convincingly and can be wrong, and a wrong lesson applied silently is the worst
outcome. Answers where the user rejected every option and wrote their own are kept, because those
say the question itself was wrong.

This release also documents the setting in the guide, which #1018 shipped without.

### Project colours reach every kind of cell (#1013, closes #1006)

The six chrome colours in `.mulmoterminal.json` only ever took effect in Claude cells; Shell
(launcher) and Command cells never defined the CSS variables and fell back to the defaults. Rather
than adding the missing wiring to two more files — the same hole had been found three times — the
wiring moved into one shared place so a new cell type cannot miss it.

### A trailing slash in `cwd` no longer breaks live reload (#1016, fixes #1002)

`existingWorkspace` validated a path without normalising it, so `/a/b/` passed every guard and
became the effective cwd verbatim. That value is used downstream as the *identity* of a directory —
PTY cwd, the cwd returned to the cell, the dir-config subscription key — so one directory had two
names, and an announcement published for `/a/b` never reached a cell opened as `/a/b/`. Normalising
at `resolveWorkspace`, the single gate all seven call sites pass through, fixes the chain at its
source.

### Sessions that survive a restart keep their folder on the phone (#1025, fixes #1021)

A session still alive in tmux after a server restart appeared in the phone list with neither `cwd`
nor a work item. The cause was not that tmux cannot be asked — it was that the server never
remembered. `markDevTerminalSession()` already receives the cwd from its caller; it now records it,
in a **separate** append-log file rather than by changing the shape of `dev-terminal-sessions.json`,
which older versions parse and would drop entirely.

### The phone session list carries each cell's issue / PR (#1017, refs #1014)

Each row gains `work` — the issue and PR numbers, the headline and the phase — so a phone client can
show what the header already shows. Data only; the display lives in another repo.

### CI stops waiting 15 minutes on a hung review (#1022, closes #1020)

`codex exec` does not run slow, it stops: the logs show the PR thread read, then fifteen silent
minutes to the timeout. The job now cuts a hung run short and retries once.

## mulmoterminal@2.5.2 — 2026-07-28

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.5.2.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.5.2.html))

Four built-in themes become as many as you like, and the reasoning behind a change now outlives the
terminal it was made in.

### Your own colour scheme in the theme picker (#1001, closes #996)

A colour scheme written into `themes` in `~/.mulmoterminal/config.json` appears in Settings' theme
picker beside the built-in four, and recolours the whole app — grid, headers, panels and the
terminals. A theme `extends` one of the built-ins and overrides only the tokens it cares about, so
three colours make a complete theme.

Two decisions are worth knowing about. The light-theme rules in `style.css` now key on
`:root[data-appearance="light"]` instead of enumerating the built-in ids — with the id list, a
custom light theme kept the dark-background status pills and became unreadable. And
`themeIdSchema` validates the SHAPE of an id rather than an enum, so a directory's
`.mulmoterminal.json` can pin a custom theme; whether that id exists is checked where the global
`themes` list is in scope.

The guide ships four complete sample schemes — Van Gogh (Arles), Mondrian, Picasso Blue, Matisse —
each with every token filled in and a note on why the colour is where it is.

### A decision log for the workspace (#999, closes #997)

Sessions record the decisions they make into a workspace log, so the reasoning behind a change is
still there after the terminal that made it is gone.

### Windows CI is green again (#1007)

Three specs assumed POSIX-shaped paths and a Unix-shaped `HOME`: `realpathSync` hands back the 8.3
short name on a Windows runner (only `realpathSync.native` expands it), git prints POSIX separators
even on Windows, and `os.homedir()` reads `USERPROFILE` rather than `HOME`. Tests only — no
implementation changed, and `docs/windows-gotchas.md` was corrected where it had sent the author to
the wrong resolver.

### Documentation (#1009 and follow-ups)

The `#782` notes no longer name the canvas renderer as the suspect for the scrollbar and selection
problem — the cause was tmux. The context-window figures were reworded so they do not read as
measurements nobody took.

## mulmoterminal@2.5.1 — 2026-07-28

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.5.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.5.1.html))

The Windows folder picker is the dialog Explorer actually uses, a reply's last code block can be
copied without dragging the terminal's indentation along, and a cell can tell an issue that it is
being worked on.

### Windows: the Explorer-style folder picker (#1004, fixes #1003)

The Working-directory picker opened the legacy "Browse For Folder" tree — no address bar, no path
box — so reaching a project meant clicking down the hierarchy. `winArgs()` used
`System.Windows.Forms.FolderBrowserDialog` under the stock `powershell` (5.1 / .NET Framework),
which has no modern mode; the file picker was already the Explorer-style `OpenFileDialog`, so only
the folder one had been left behind.

It now asks the shell for its own `IFileOpenDialog` with `FOS_PICKFOLDERS`. PowerShell 7 would have
been the smaller change (its `FolderBrowserDialog` is modern), but `pwsh` is not installed by
default on Windows 11, so that would only have fixed it for people who had already installed it.
The COM interop is wrapped in a `try`/`catch` that falls back to the old dialog: a runtime that
cannot compile the interop costs the nicer dialog, not the ability to choose a folder.

Reported by an external contributor with the cause already located down to the function.

### Copy the last code block of the latest reply (#995, fixes #865)

A cell-header button puts the last fenced code block of the agent's most recent reply on the
clipboard. Selecting it in the terminal instead carries every line's leading whitespace, which
mangles a paste into Discord or Slack — this reads the original text from the agent's transcript
rather than off the screen.

### Tell the issue you are working on it (#987, #979 Phase 2)

With `"issueWorkComments": true` in `~/.mulmoterminal/config.json`, a cell comments once on the
issue it is working on, and again when its PR merges — closing the issue if GitHub has not already.
The comment names the working directory by folder name only, never the path, since these land on
public issues.

Off by default: it writes to GitHub under the user's account, often on an issue somebody else
filed. The design problem was idempotency rather than posting — the caller is a poll, so every open
tab re-asks on every tick and a reload asks again. A per-key in-flight collapse handles concurrent
asks, a process memo handles repeats, and an invisible marker in the issue thread handles a
restarted server. A merge is only announced when this session watched it happen, so switching the
setting on does not comment on issues that were finished weeks ago.

### `Opus · ctx 290%` (#986)

`CONTEXT_WINDOWS` is a prefix-matched list and `claude-opus-5` matched none of the `opus-4-x`
entries, falling back to `opus` (200k) against a real 1M window — exactly five times too small.
Opus 5 is listed now, and a percentage that cannot be real is no longer displayed.

### Guide audit (#994)

The configuration, feature-list, basics and advanced pages (8 files across both languages) were
brought back in line with the implementation after 2.2.0–2.4.0, reordered so the most-reached-for
settings come first, given headings that can be found by symptom, and illustrated with three
screenshots of the Settings modal.

### Characterization tests for the `gh` argv (#988, part of #981)

Pins what the four read-side features ask `gh` for, so moving them behind a forge interface can be
shown to keep the observable behaviour identical. Tests only — no implementation touched.

## mulmoterminal@2.5.0 — 2026-07-28

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.5.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.5.0.html))

The rate-limit windows every session shares are now on screen instead of a `/usage` command away,
and a config written by a newer version survives being read by an older one.

### The 5h / 7d windows, in the grid header (#387, #976)

Both windows, for Claude **and** Codex, visible whenever the grid is. Running a grid of agents is
what burns them fastest and nothing in the app showed them; the only way to look was to type
`/usage`, which happens after wondering rather than before.

Where the numbers come from differs per agent, and that decided the design:

- **Codex writes both windows into its own session file**, so reading them costs nothing.
- **Claude has no such file.** The figures exist only in the payload handed to a `statusLine`
  command, and only after a session's first API response — verified by measurement, along with the
  fact that `claude -p` never invokes a status line at all. So MulmoTerminal runs a **hidden session
  of its own**, asks one trivial question, reads the answer, and closes it.

That query spends the budget the gauge reports, so it runs **only while a browser is showing the
gauge** and only when the held value is over ten minutes old. The last reading is cached, so opening
the grid shows numbers immediately rather than after a probe.

A missing window is never drawn as `0%`. Upstream has removed `rate_limits` from the payload once
already (anthropics/claude-code#40094), and a gauge reading zero when the truth is 86% is the worst
thing this data could do.

### Which PR / issue a cell is working on (#979, #983)

Each cell's header now says what that cell is on, as `#977 → #966` — the branch's PR, and the issue
that PR closes. It **disappears the moment the PR is merged or closed**, so a stale chip cannot
outlive the work.

The issue comes from the PR body's closing keyword (`Fixes #966`), which the author wrote on purpose.
A branch named `fix/966-…` is treated as a **candidate only** and shown after confirming the issue
exists — `release/2026-07-28-hotfix` would otherwise be reported as issue #2026, and no pattern can
tell a year from an issue number.

**If you have configured `chips` yourself, add `"work"` to see it.** A configured list is the whole
list, as it always has been; the default set already includes it.

### An older version no longer erases a newer version's settings (#966, #977)

`~/.mulmoterminal/config.json` is shared by every instance on the machine. An older build rebuilt
the file from the fields it knew, so any setting added by a newer one was **silently deleted** the
next time the older one saved — which a preset being recorded on launch is enough to trigger. Found
while testing `copyOnSelect` against a running 2.2.0. Unknown keys now survive a write untouched.

### Also

- **Which clone made a PR** is appended in more of the paths that create one, not only the button (#974).
- **The activity timeline** no longer renders underneath the panel it was opened from (#968, #980).
- **Focus after leaving zoom** returns to the terminal instead of being dropped (#965, #967).
- Dependency updates (#975), and a refactor of the remote-host parsing (#981, #982).

## mulmoterminal@2.4.0 — 2026-07-28

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.4.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.4.0.html))

Reloading the page stopped answering 404 to every `npx` user, the file pane became somewhere a
clicked path can land and something a reload does not empty, and a `.mulmoterminal.json` can now
explain itself.

### Reloading a page under `npx` answered 404 (#954, #963)

Startup worked; the router then rewrote the URL to `/terminals`, and reloading **that** tab
returned "Not Found". Recovering meant editing the URL by hand — and the move that triggers it is
the one made when something already seems wrong: restart the server, reload the open tab to
reconnect.

`send` runs its dotfile check over the **whole absolute path** when given no `root`, and the
default `dotfiles: "ignore"` answers 404. `npx` expands the package under `~/.npm/_npx/…`, so
every npx install failed. The `express.static` mount immediately above passes a `root`, which is
why the assets loaded and only the deep link 404'd — the asymmetry that made it look like a
routing bug rather than a serving one.

Present since vue-router arrived (#161), but the default view was `/` back then, so only someone
who navigated and then reloaded hit it. #883 made the grid the startup view in 2.1.0, putting
every user on a deep route from the first second.

Reported and diagnosed by @ystknsh, down to the line in `send` and a minimal reproduction.

Sweeping the rule across every call site found **a second instance**: `/api/sound` served a
configured sound file the same way, so a custom chime under `~/.mulmoterminal/` never played. The
two fixes differ — a fixed serving root takes `root`, an arbitrary configured path takes
`dotfiles: "allow"` (which the sibling directory-sound route already passed, the asymmetry that
marked this as an oversight). A spec now requires every `sendFile` to say which one it means, so
a future call site cannot forget.

The existing spec tested the route **pattern** only and stayed green through the whole bug; it now
also asserts that index.html actually comes back, from a dist under a dot directory.

### Binding to a non-loopback address now lets that browser attach (#956, #964)

`MULMOTERMINAL_HOST=192.168.11.6` bound the server where it was asked to and then refused the
browser that arrived — the page loaded and the terminals never attached. The allowed origins did
not follow the bind decision.

Naming an address now does both jobs: bind there, and accept a browser that opens it. A wildcard
bind cannot infer what will be typed, so that case still needs
`MULMOTERMINAL_ALLOWED_ORIGINS` (comma-separated). Loopback stays unconditional.

This began as a "spec or bug?" judgement — the guide said the setting was for port forwarding,
not for another machine's browser, and the reported behaviour matched. It was treated as a bug
because the check stopped only honest browsers while stopping no attacker.

### A clicked file path opens beside the terminal that printed it (#910, #953)

The file pane shipped in 2.2.0 with one way in: a toggle in the enlarged cell's header. Clicking
a path in terminal output still either took over the screen (source, via the full-screen view) or
opened a browser tab (Markdown, JSON, CSV) — neither of which is "look at this file while
watching the terminal", which is what the pane exists for.

While a cell is enlarged, the pane now takes the click first, opening itself if it was closed. It
takes everything it can render — the in-app set plus the rendered routes — derived from the two
existing extension tables rather than a third one, so a new extension reaches the pane without a
second edit. Images, PDFs and video keep the browser tab, where they display better than an empty
editor would. A path outside that cell's directory keeps its old route: the pane cannot walk above
its root.

Running it surfaced a defect in the pane itself, invisible to every unit test: the tree and the
open file shared one "latest request wins" counter, and nothing had ever started them at the same
time. Opening a file while the tree was still loading discarded the tree's result, leaving the
file open next to "Empty directory." Fixed with a counter each.

### The pane survives a reload with its file still open (#958, #959)

Whether the pane was open and how wide it was were already remembered; the file and the expanded
tree were not, so a reload dropped you at the tree root. The memory was keyed by cell uid — right
for a session, useless across a reload, since the number is not the same one afterwards.

A directory-keyed copy now goes to localStorage, read only when the in-memory map has nothing.
That entry is handed out **once per session**: it describes the one pane that was on screen before
the reload, not a default for the directory, so a second terminal in the same repository still
starts on its own empty tree.

Nothing snapshotted on the way out either — the state was written only when the pane closed or
re-rooted — so `pagehide` now does.

### Directory colours reach the new-terminal chips (#949, #951)

The directory chips on the new-terminal screen carry a 3px stripe in that directory's configured
colour. A stripe rather than a background tint: the chip's background already means "a session is
running here", and a colour on top of that would collide. A directory with no colour is unchanged.

### A `.mulmoterminal.json` can explain itself (#950, #952)

Settings gained a **Directory settings** section. Opening a row shows the values in effect (colours
with a swatch), which file each came from, **keys dropped in validation**, and **keys this app never
reads** — a misspelt `badgeColour`, or a global-only setting written per-directory. Read-only; writing
is still the `mulmoterminal-config` skill.

It exists for the question "why isn't my setting working", where the answer is almost always in one
of the last two lists and was previously invisible.

### `NODE_ENV=production` leaked into every terminal (#955, #962)

The launcher exported it to every spawned session, and yarn v1 reads it — so `yarn install` skipped
devDependencies **and reported success**. The launcher now adds `PORT` and `CLAUDE_CWD` and nothing
else; a `NODE_ENV` the user exports themselves still passes through. Express's own production
behaviour (no stack traces in error responses) is now set explicitly rather than inherited from the
variable.

### Codex auto-review timed out on large diffs (#960, #961)

The CI review job's timeout is 15 minutes.

## mulmoterminal@2.3.0 — 2026-07-27

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.3.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.3.0.html))

Agents now sign off with what you asked for and what came of it, a mouse selection can reach the
clipboard on its own, and the toolbar says which of its buttons change the view you are in.

### Every session ends its replies with the request and its outcome (#942, #943)

Coming back to a grid cell after a while, the standing request and what came of it were only
recoverable by scrolling back through the whole session. Every Claude session is now spawned with
`--append-system-prompt`, asking the agent to close a reply with a short summary **when it hands
control back** — the work is finished, or it has stopped to ask something.

The summary names the request **for the conversation as a whole**, what was achieved, and what was
not and why. The first of those is the point: after several turns of refinement the agent still
states what was asked at the *start*, folding the later turns in as qualifiers rather than
replacing them.

It deliberately stays quiet mid-work and on replies that involved no work — a factual question, a
greeting — because a block on every turn stops being read. That balance was tuned against a live
model, not written blind: an earlier draft told the agent to stay silent when in doubt, and it then
skipped a *finished* one-file task, which is exactly the moment worth summarizing.

Always on, with no setting. Sonnet and Opus follow it reliably; Haiku was observed ignoring it, so a
directory pinned to Haiku may not see it. Codex sessions are unaffected — the CLI has no equivalent
flag.

The prompt is passed inline rather than as a file, for the same reason `--settings` is: the sandbox
spawn runs in a container that cannot read a host path. It carries no ASCII `"`, which would break
the Windows argv invariant that moved the JSON payloads to files in the first place — a guard test
now sits next to the prose so a future edit fails where the wording is written.

### Copy on select, as an opt-in (#900, #940)

`{ "copyOnSelect": true }` in `~/.mulmoterminal/config.json` puts a mouse selection on the clipboard
the moment it settles, with no key pressed — the PuTTY / iTerm2 behaviour. **Off by default**,
because it changes your clipboard when you may only have meant to highlight something while reading.

This is the first place in the app that writes the clipboard itself. A selection asks the browser
for nothing, unlike the copy *key* added in 2.2.0, where standing back and letting the browser copy
was the whole implementation. Everything below follows from that difference: a whitespace-only
selection and a repeat of the text already there are both skipped, so neither can silently overwrite
something you wanted to keep, and writes are serialized so two quick drags cannot land out of order.

Over plain `http://` the browser gives a page no clipboard access at all, so it falls back to asking
xterm to copy the way the keyboard shortcut does — which works, but needs the terminal to still hold
keyboard focus. It composes with the `copy` keymap action rather than replacing it.

### A star button in the grid header (#932, #937)

One click stars `receptron/mulmoterminal`, authenticated with **your own `gh` login** — the same
authentication the cross-repo PR and issue views already use. The server never holds a token.

The design is mostly about the exit. Once the repo is starred, or once the repository page has been
opened from the button, it never appears again and the app stops asking the server about it at all.
That is why it uses the real star API rather than a plain link: a link can never tell whether it was
followed, so the button could never decide to leave. "Cannot tell" — no `gh`, not logged in, offline
— is kept as a third state distinct from "not starred", so the button hides rather than becoming a
control that does nothing.

### The view switch is fenced off from the rest of the toolbar (#941, #947)

**Chat** and **Grid view** are the only buttons in the header nav that change *which view you are
in*; Collections, Wiki, Pull requests and the rest all act within the view you are already in. They
sat in one evenly-spaced row that hid the distinction. The pair is now grouped behind a rule — the
same treatment the grid's status tally already had at the other end of the nav — and carries a
`role="group"` so the structure reaches a screen reader too, which a border alone never does.

### The directory in the enlarged-terminal side list truncates from the front (#944, #945)

Enlarging a cell puts the other sessions beside it as a roster, and the directory on each row was
cut from the *end*. The column is narrow, so what disappeared was the project name — the part you
were actually reading — leaving the prefix every path shares. It now truncates from the front
(`…rminal2/src/components`), matching the grid cell headers, and the full path is in the tooltip.
The filmstrip thumbnails had the same problem and got the same fix.

### History tabs are readable on dark themes again (#946)

Idle session tabs in the second toolbar row rendered as pale grey text on a pale grey box. The app
builds Tailwind **without preflight** on purpose — every existing component uses scoped CSS, so a
base reset would repaint all of it — which means a `<button>` with no `bg-*` falls back to the
browser's default `ButtonFace`. The tab bar styled only the active side, so idle tabs picked up the
UA button face and put `text-secondary` on top of it. They now declare `bg-transparent` and let the
bar's own background through. All four dark themes were affected; an audit of every `<button>` in
`src/` found this was the only one missing a background.

## mulmoterminal@2.2.0 — 2026-07-27

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.2.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.2.0.html))

The in-app file explorer moved next to the terminal, and editing it stopped being able to lose
your work — or the agent's. Alongside it: the mouse no longer zooms the page out from under
you, the notification bell can tell "finished" from "waiting", and the terminal gained keyboard
copy/paste.

### The explorer and editor open beside an enlarged terminal (#910, #925)

Until now the file explorer was a **full-screen** view: to read a file you covered the terminal
you were reading it for. Enlarge a grid cell (**⤢**) and its header now carries a **folder**
toggle that splits the enlarged area — terminal on the left, the same explorer + editor on the
right, rooted at that cell's directory. Drag the divider, or focus it and use ←/→, Home, End.

It works in **both** zoomed layouts (cockpit roster and thumbnail filmstrip). The pane re-roots
as you walk the zoom between terminals, and whether it is open plus how wide it is are
remembered per browser. The terminal keeps a minimum width, so a squeeze shrinks the pane
rather than reflowing xterm into garbage.

Nothing was rebuilt for this: the full-screen view and the pane are the same component, so
Markdown preview, syntax highlighting and everything else came along unchanged.

### A save can no longer overwrite the agent that edited the same file (#910, #916)

The editor sits in a directory where **an agent is writing the same files**. Saving used to
send the buffer and let the last writer win, so "open a file, let Claude rewrite it, press
⌘S" silently threw away what Claude wrote.

Reading a file now returns a **version** alongside its text, and saving sends that version
back. If the file changed meanwhile the write is **refused (409)** and nothing is written; a
banner offers to reload the disk's copy or to overwrite deliberately. The version is a content
hash rather than a timestamp — a one-second-resolution filesystem, or two writes inside a
clock tick, would report "unchanged" for exactly the race this guards.

### Three generations of every file the editor touches (#910, #926)

Opening a file, and replacing one, keep a copy under `~/.mulmoterminal/backups/`. **Outside the
project**, so a `.bak` never shows up in `git status` or in the agent's view of its own repo.
Re-opening unchanged content doesn't rotate a generation in, and a backup that can't be written
never blocks the read or the save it was taken for.

### Leaving an open file saves it, instead of asking (#910, #928)

The editor sits beside a terminal you are working in, and the enlargement moves from keys and
filmstrip clicks — so `Discard unsaved changes?` interrupted the very flow the pane exists to
sit beside. Switching files, moving the zoom, closing the pane, navigating away and closing the
tab now **save** instead of prompting. What a save replaces is in the backup store, which is
what makes not asking defensible.

A parting save that loses the version race can't raise a banner — you are already leaving — so
your version is **banked** and the file left as the other writer left it. If neither the save
nor the backup lands (server down, disk full), anything that *can* stay does: the file doesn't
switch, the pane doesn't close, the tree doesn't re-read.

### An open file that changes on disk says so, before you save (#910)

The 409 tells you at the moment you save. Now you usually know sooner: Claude's write hook
already reports every tool call, so a write to the file you have open reaches the editor
**immediately** — and a **30-second** version check covers everyone the hook cannot speak for
(Codex reports through a different channel; git, builds and other editors through none).

A **clean** buffer simply takes the new content, so the pane reads as a live view of what the
agent is doing. A **dirty** one raises the banner instead of choosing for you. No filesystem
watchers: each terminal's directory is somewhere else, and on Windows a watch on an 8.3 short
path can abort the process outright.

**Two paths remain unguarded**, both noted in the code:

- Closing the **full-screen** view outright unmounts the editor, so if the backup store is also
  refusing writes at that moment, the buffer is gone.
- On tab close the browser caps a `keepalive` request at **64 KB**, so a very large unsaved
  buffer may not make it out.

### Per-cell memory for the pane (#910, #929)

Walking the zoom between terminals no longer means re-opening the same three directories. Each
cell remembers which directories were open and which file — **saved state only**: the buffer
went to disk (or the backup store) on the way out, and the content is re-read from disk on
return, because the agent has usually rewritten it since. In memory, so a reload starts clean:
paths remembered from a previous session may not exist any more, and restoring them would only
mislead.

### The mouse no longer zooms the page (#896, #901)

`Ctrl`+wheel — which is also what a trackpad pinch arrives as — rescaled the whole page,
dragging the layout and xterm's fit with it. Both are ignored now. Keyboard zoom
(`Cmd`/`Ctrl` `+` / `-`) still works when meant, and a phone's finger pinch is untouched; the
in-app font size is the way to make terminal text bigger, since it re-fits the PTY.

### Keyboard copy and paste in the terminal (#900, #933)

Two `keymap` actions, `copy` and `paste`. **Nothing is bound by default** — any key bound here
is taken from the terminal underneath. They dispatch inside the terminal rather than from the
grid's handler, which matters twice: the grid ends every match with `preventDefault()`, and for
paste that would cancel the browser's own paste (which is what actually inserts the text),
while `copy` has to fall through when there is no selection so `Ctrl+C` still sends `^C`.

### Notification sounds per kind, and one storm fixed (#873, #917, #874, #927)

The bell can sound differently for **finished** and **waiting**, each switchable on its own,
with presets shipped so no file of your own is needed.

The fix that comes with it matters more: a **subagent** finishing raised the "it wants you"
notification while the main agent was still working. On a long run with many subagents that was
a stream of false alarms.

### Ordering the grid by directory (#876, #881)

`orderPriority` in a directory's `.mulmoterminal.json` decides where its cells sit — lower
first. Directories without one keep the existing behaviour.

### Directory settings reach the cells that were missing them (#906, #911, #915)

Shell (launcher) and Command cells now carry the directory name badge and follow that
directory's theme and font, which terminal cells always did. The resolution of those settings
moved into one place (`Terminal.vue`), retiring four separate `dir-*` prop wirings — the reason
the three cell types had drifted apart in the first place.

### A configurable terminal font, with CJK in the default stack (#864, #870)

`fontFamily` sets the terminal's font. The default stack now carries CJK faces, so Japanese in
the terminal stops falling through to whatever the browser picked — which is what misaligned
box-drawing frames.

### Collections push to Google Calendar (#897, #907)

Following `collection-plugin` 1.2.x. The route path and the status-vs-body split were matched
against MulmoClaude's implementation rather than guessed, which is what made the difference
between "works" and "works the same way in both hosts".

### `addDirs` (#908, #912)

`.mulmoterminal.json` can pass extra `--add-dir` arguments to the agent.

### Fixes and test debt

- A **git chip** squeezed into a narrow cell collapsed into what looked like an empty badge (#921, #922).
- `fetchJson` swallowed the server's explanation and showed a generic error instead (#913, #920).
- Mounted components were left behind by specs, which is how flakes appeared in unrelated files (#903, #904, #918).
- Font changes reaching the PTY — the point of #860/#864 — had no test (#919).
- Windows CI: POSIX path literals in specs, and an `add-dirs` test that assumed them (#923, #934, #935).
- The immediate (hook-driven) half of external-change detection had no test; only the 30-second poll did (#936).

## mulmoterminal@2.1.1 — 2026-07-27

> **Setup guide:** [What changed in this release](https://receptron.github.io/mulmoterminal/guide/en/v2.1.1.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.1.1.html))

A follow-up to 2.1.0's grid-first startup: the header now carries different buttons in each view, and a full-screen panel returns you where you opened it. Nothing to configure.

### The toolbar differs between the two views (#886)

With the grid as the startup screen, the screen for **supervising agents** was leading with buttons for **reading content**. The grid now keeps New terminal, cell ordering and the status tally, plus **Pull requests** and **Worklog** — the two things you consult *while* supervising. Collections, Accounting, Wiki and pinned favourites moved to the single view, where those surfaces belong. Both views keep the chat / grid pair, or a user could get stranded in whichever view they were in.

Worklog also moved out of the right-hand end of the header into the grid's own row, next to Pull requests.

### Closing a panel returns you where you opened it (#886, #889)

Collections, Wiki, PRs, Accounting and Files each render below the header. Closing one pushed to the single view unconditionally, so opening Pull requests from the grid and closing it moved you off the grid. The origin now rides the **history entry**, so browser back/forward restores that entry's own origin rather than a stale one, and a direct load — which has no origin — still falls back to the single view.

Three things had to line up, and getting them from one flag is what made the first attempt worse rather than better:

- **Which buttons the header offers** follows the view *underneath*, so an overlay opened from the grid keeps the grid's buttons instead of hiding the one just clicked.
- **Which button is highlighted** follows the route — an open panel is not the grid even when the grid is underneath. Sharing the first flag lit up Grid view and Pull requests at once.
- **Which shell renders** follows the route too. The overlays live inside the single view's block, so widening that check stopped them rendering at all: the URL changed and the grid simply stayed on screen.

A second defect only a real click-through found: hopping from one panel straight to another (grid → PRs → Worklog) recorded the *previous panel* as the return target, because each surface tested "am I already inside **my** overlay?". Capturing the origin only when the current screen is not itself a panel collapses entering, moving around inside, and hopping between panels into one rule — and removes the per-surface route lists that had to agree with each other.

## mulmoterminal@2.1.0 — 2026-07-27

> **Setup guide:** [How to use what this release added](https://receptron.github.io/mulmoterminal/guide/en/v2.1.0.html) — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.1.0.html))

The app opens on the grid now, the terminal font size and the cockpit roster become adjustable, and a PR says which clone it came from. **One behaviour changes without asking**: the screen you get on startup. Everything else is opt-in or purely visual.

### The default view is the grid (#883)

`http://localhost:34567` lands on the grid instead of the single view; the URL settles on `/terminals`. The single view keeps working and now has an address of its own, **`/chat`** — bookmark it to start there instead.

The change is four lines in the router, but the risk was not there. `router.push("/")` meant "back to the single view" in six call sites — including the toolbar's own Chat button, which would have started flying to the grid. All six navigate by route NAME now, which is what makes `/` a one-line decision rather than a fact spread across the codebase. A **seventh** site was found only by the tests: `useFilesView` fell back to the string literal `"/"` when a `/files` entry carried no origin, a shape no `push("/")` grep would surface.

Two consequences worth stating: a mistyped URL now lands on the grid, and opening the app no longer attaches the single view's terminal — that session lives in tmux, so it returns the moment you open `/chat`.

### Terminal font size, globally and per directory (#860, #866)

`fontSize` was hardcoded in the xterm constructor. The Settings modal now has a stepper (remembered **per browser**, so a phone and a desktop on one server keep their own), and a directory's `.mulmoterminal.json` can set `fontSize` to win for its own terminals. Range 8–32, default 14; out-of-range clamps, non-numbers are ignored.

The part that isn't plumbing: a size change alters the cell metrics, so `cols`/`rows` change and the PTY has to be told. Setting the xterm option alone would reproduce exactly what makes browser zoom useless here — xterm's grid and the shell disagreeing about the geometry, so the cursor and the wrap points drift.

### Cockpit roster line counts (#877, #880)

How many lines each roster row gives the AI summary, the last prompt and the latest reply is now `cockpitLines` in `~/.mulmoterminal/config.json`. **Defaults are 2 / 2 / 3 and omitting the key changes nothing.** Raise `summary` to read what an agent is doing without zooming in.

Originally proposed and implemented by @meki-nana in #863.

### A PR says which clone it came from (#872, #879)

With several checkouts of one repo side by side — `myrepo`, `myrepo2`, `myrepo3` — a PR on GitHub said nothing about which produced it. A PR created with **⧉ Open PR** now ends its body with `work in myrepo3`: the name of the MAIN checkout, not the worktree, since the branch is already on the PR.

`--body` on `gh pr create` replaces what `--fill` derived from the commits rather than adding to it, so the line is appended in a second step — and because both steps run after the PR exists, a failure there logs and leaves the PR reported as created. Three guards keep it from stacking: only newly created PRs, an idempotent append, and no write at all when the body would not change. On by default; `prWorkdirFooter: false` opts out, read per PR so no restart is needed.

### The interface uses icons, not emoji (#875)

Every emoji in the UI is a **Material Symbols** glyph now — cell toolbars, overlays, menus, the settings modal — with tooltips and labels unchanged. A header button in config takes `icon` (a Material Symbols name); `emoji` still works and still wins when both are set, so existing configs render exactly as before.

Screen readers were part of this: a Material Symbols span carries its ligature name as real text, so "Run" was announcing as "play_arrow Run expand_more" until every decorative icon span became `aria-hidden`.

### Outside pull requests are closed automatically (#867, #868)

A pull request from outside the development team gets a comment pointing at [CONTRIBUTING.md](https://github.com/receptron/mulmoterminal/blob/main/CONTRIBUTING.md) and is closed, regardless of size. **Issues stay welcome** and are the way in: open one, agree on a plan, a maintainer writes the PR. The rationale — reviewing a large unfamiliar diff costs more than writing it, and this app runs agents against a user's real machine — is in that file.

### Also in this release

- **Windows:** the buffer-health fuzz test no longer fails on a slow runner (#858, #859).
- Dead types and the two actionable lint warnings are gone (#869); merged plan files moved to `plans/done/` (#871).

## mulmoterminal@2.0.1 — 2026-07-26

Hardening of the local server's network surface, plus a dated setup guide for each recent release. **Upgrading is recommended.** Nothing changes for an ordinary local install.

### The server listens on loopback by default (#856)

`server.listen()` was called with no host, so Express bound every interface — and this server has no authentication of its own, so `/api` routes, the terminal WebSockets and the routes that spawn a PTY answered whoever could open a socket. It binds `127.0.0.1` now.

`MULMOTERMINAL_HOST` widens it deliberately, which is what a container or WSL forwarding a port needs. The startup warning that fires when the binding is not loopback is classified from `server.address()` — what the OS actually bound — rather than from the string that was requested: `localhost`, `127.1` and `127.000.000.001` are all ways to ask for loopback, and a hosts file can point `localhost` somewhere else entirely. A warning that fires on a safe setting teaches people to ignore the one that matters.

The same-origin predicate also stopped inferring that a caller must be local. It had trusted any request without an `Origin` header on the grounds that the server "binds to 127.0.0.1 so remote traffic can't reach us" — an assumption nothing enforced. It takes the peer address now and checks it, so that trust is verified rather than assumed, and the argument is required so a call site cannot omit it silently.

### One same-origin gate for state-changing requests (#857)

Loopback is still reachable from the user's own browser, so a site they visit can `POST` to `localhost`. It cannot read the reply, but the side effect lands. A cross-origin JSON body is already stopped by the failing preflight, and a simple request arrives with a body `express.json` does not parse — so the exposure was small. The shape was the problem: of 46 state-changing routes the origin check was on some and not others, and a route added later inherits whatever the author remembers.

The gate sits ahead of every route. Safe methods pass — gating them would not stop a cross-site `<img src=localhost>`, which sends no `Origin` at all, and would break the media loads that cannot send a header. The `view-data` endpoints are exempt: a custom collection view is sandboxed HTML with an opaque origin by construction, carrying an HMAC capability token scoped to one slug, which is both stronger than an origin check and incompatible with one.

### Dated setup guides for recent releases (#854)

The changelog records what changed; it does not say how to turn a thing on, and for something like `keymap` there was nowhere obvious to look. Each release now ships `docs/guide/{en,ja}/v<version>.md` — open this file, paste this, restart what, how to tell it worked, what breaks on a Mac — written as a snapshot of that moment, with the date in the first line and links out to the living guide for whatever changes later. Eleven releases, both languages, linked from the top of each changelog entry. A fix-only release gets one too, answering the question an upgrader actually has: nothing to configure, here is what was broken, here is how to tell you have the fix.

## mulmoterminal@2.0.0 — 2026-07-26

> 📘 **[How to use what this release added](https://receptron.github.io/mulmoterminal/guide/en/v2.0.0.html)** — step-by-step setup for the keymap, Push kinds and the phone features, written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v2.0.0.html))

Keyboard shortcuts arrive, Web Push becomes selective, and the phone companion gains three abilities. Nothing here changes an existing install's behaviour: the keymap is empty until you write one, and Push keeps notifying exactly as before unless you narrow it.

### Keyboard shortcuts — a user-defined keymap (#837, #843, #841)

Drive the grid without reaching for the mouse. **There are no defaults**, deliberately: every key you bind is one the program inside the terminal stops receiving, and only you know whether that trade is worth it. Bindings live in `~/.mulmoterminal/config.json` under `keymap`.

- **`zoom-toggle`** — enlarge / collapse, and the ONLY action that changes that. It enlarges whichever terminal the cursor is in, and collapsing leaves the cursor there, so a round trip never loses your place.
- **`next-attention`** — move to the next terminal worth looking at: awaiting input, then finished-and-unreviewed, then idle, skipping anything mid-turn. Cycles rather than stopping at the end. Zoomed it moves the enlargement; un-zoomed it moves the keyboard focus, switching page if the terminal is on another one.
- **`zoom-next` / `zoom-prev`** — walk the enlargement along the on-screen order.
- **`terminal-new`**, **`terminal-new-adjacent`** (beside the current terminal, inheriting its directory — the nearest thing the grid has to a split), **`terminal-close`**.

Modifiers match exactly, so binding a bare key leaves `Shift`+key to xterm's scrollback. A **malformed binding stops the server from starting** and prints the offending line: a silently dropped typo looks identical to a shortcut that simply does not work, which sends people hunting in the app for a one-character problem in a file. An unknown action name only warns, so a config written for a newer version still loads. Two actions on one keystroke warn, naming the one that actually fires. **Settings → Keyboard shortcuts** lists every action and its binding — including the unbound ones, since that is how the actions are discovered at all.

The guide carries five ready-made keymaps (minimal, arrow-keys, tmux-flavoured, iTerm2-flavoured, supervising-many-agents) and the platform traps, documented from Apple and MDN: on macOS the top-row keys are media keys and deliver no keydown at all without `Fn`, `Option`+letter arrives as the composed character rather than the letter, and `Cmd`/`Ctrl`+`W`/`T`/`N` are reserved by the browser and can never be bound.

### Web Push, per kind (#851)

Push fired on both finished turns and permission prompts, with one global on/off as the only control — so asking to be told when a task finishes also meant a notification on every permission request during it. `pushKinds` chooses which moments notify, from Settings. An unset value keeps both, so upgrading loses no notifications; an explicit empty list silences every kind while leaving the toggle on.

### Phone companion (#836, #840, #844, #849)

- **Launch a terminal from the phone**, in the working directory of the session on screen.
- **Quick-reply chips you define yourself**, tapped to drop your own phrases into the input box.
- **A link to GitHub** from the session screen when the directory is a GitHub repository.
- A guide page describing what the phone can ask this host to do.

### Fixes

- **A terminal killed by xterm recovers in place** instead of demanding a page reload (xterm 6.0.0 buffer corruption, #846 / #848).
- **Clicks reach clickable elements inside a TUI again**: the click reports that disappeared when #729 was reverted are synthesised (#847).
- The phone's GitHub link points at the repository root — the `tree` form 404s on some repositories (#839).

### Maintenance

- `@mulmoclaude/core` → `^1.6.0` and `material-symbols` → `^0.45.9`, with the lockfile deduped. A nested copy of core 1.5.0 was genuinely installed alongside 1.6.0, so its module state was not shared and its native bindings initialised twice (#853).
- `isRecord` is one implementation in `common/` instead of 29 local copies, and it rejects arrays (#828 / #852).
- Documentation: how a clicked file path routes by extension (#835), the docs-site link at the top of the README (#838), and the fact that `yarn typecheck` does not compile the specs — only `typecheck:test` does (#842).

## mulmoterminal@1.12.0 — 2026-07-26

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.12.0.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.12.0.html))

No new features — this release is entirely durability and correctness work, plus a dependency refresh. Every item below is a failure a 1.11.1 user can hit today without being told why.

### Your configuration can no longer be destroyed by a crash

- **`saveAppConfig` wrote non-atomically** (#822): `writeFileSync` truncates the destination and then fills it, so a crash, a kill, or a full disk mid-write leaves a half-written `config.json`. The next boot reads that as corrupt, and the lenient loader turns corrupt into an empty config — every provider, launcher, and header button, gone. `server/files/atomic-write.ts` exists for exactly this ("so a crash mid-write can't leave a truncated one behind") and was already used by feeds and scheduled sessions, but not by the file whose loss costs the most. It has a synchronous sibling now, and both `saveAppConfig` and the cwd presets go through it. A failed rename throws, which the callers already report as "the save failed" — with the previous file still on disk, which is the point.

  No retry loop in the sync version on purpose: the async one can wait out a Windows lock, but a synchronous caller cannot stall the event loop. The writer and renamer are injected, because the property that matters — that the destination is never opened for writing — is invisible from outside; the difference only shows if the process dies between the two calls. The first version of these tests passed just as happily against a plain `writeFileSync`, so they now assert on the calls themselves.

- **API tokens outlived their sessions** (#822): `cleanupSessionSettings` only ran from `reap()`, which a crash never reaches. What stayed behind was not inert — a provider session's settings file holds its API token, so the token survived the session, survived being rotated or revoked, and survived the provider being removed from the config. Boot now prunes every settings file not backed by a surviving tmux session; nothing else can still be reading one, since a PTY without tmux died with the server that owned it. Files belonging to live sessions, and files we did not write, are left alone.

### The phone link recovers instead of going quietly dead

- **The Firestore command channel stopped for good after a sleep or a network change** (#823, #825): `@mulmoclaude/core`'s `startHostRunner` gives up on its listener permanently — a non-transient error stops it outright, and a transient one only survives five retries (~31s). Anything longer outlasts it, so the host went offline while the toolbar still showed the last state it happened to fetch. The first sign was the phone failing to connect, with nothing on the Mac but a single server log line.

  - **`resilientRunner`** re-subscribes on core's behalf and gives up on **time** (5 min) rather than a retry count, then passes the closure through so the client can escalate to a full re-auth from its parked blob.
  - **The listener error text core drops on the floor is kept**, logged, and surfaced.
  - **`healthNotice`** raises an urgent bell entry when the channel gives up, cleared when it comes back — asked of the notifier rather than remembered, so a notice raised before a restart is still found.
  - **`/api/remote-host/*` responses now carry `health`** (`online` / `reconnecting` / `offline`, plus the last listener error), and the toolbar shows **Online / Reconnecting… / Offline** with the cause.
  - **A 30s poll** keeps an idle tab from going stale and from never firing its auto-reconnect.

  Escalation is staged: re-subscribe for the first 5 minutes (backoff 1s→60s, which covers sleep and network moves), then give up to disconnected with a bell notice while the client re-authenticates from its parked blob (the only path that fixes an expired token), then discard the blob and prompt for Connect if that 401s. `lastError` is cleared on confirmed recovery, so a later outage cannot report a finished incident's cause. The wrapper coexists harmlessly with a fixed core.

### Windows: four silent failures, none of which said anything

All of these are invisible from POSIX.

- **A config file saved on Windows was read as no config at all** (#821): Notepad, `Set-Content`, and PowerShell 5.1's `Out-File -Encoding utf8` all write a UTF-8 BOM. Node's utf8 decode leaves the leading U+FEFF in place, so `JSON.parse` throws on character one — and this repo's config readers answer an exception with an empty config. `.mulmoterminal.json` lost its colors, badges, buttons, provider and model; `script.json` lost the Run menu; cwd presets vanished; `config.json` was judged corrupt, which the lenient loader turns into no providers, launchers, or header buttons. Nothing was ever displayed. The repo already had two workarounds for the same trap (SKILL.md frontmatter and wiki pages) — the rule was known and simply had not reached the JSON readers, so it now lives in `server/infra/read-text-file.ts`. Only a *leading* BOM is stripped; a U+FEFF in the middle is a zero-width no-break space, i.e. content. Genuinely broken JSON is still judged corrupt, which is what stops the app-config writer from overwriting a file you are editing.
- **Scheduled tasks and the translation cache had the same BOM trap** and now go through the same reader.
- **DOS device names reached the file routes** (#821): Windows resolves `CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9` in *every* directory, so `C:\anything\NUL` is the null device, not a missing file — containment answered "inside the base" and the open hit a device. `NUL` read empty; **`CON` blocked until console input arrived, hanging the request**. Extensions do not help (`CON.txt` is still CON), nor do trailing dots or spaces. The guard sits in `resolveContained`, the gate both file entry points already share, so one route cannot be fixed without the other. Windows only — `con` is an ordinary filename on POSIX. Matching is per segment, on both separators, case-insensitive, and lets `console.ts` / `nullable.ts` / `com10.txt` through.
- **Cleanup deletion threw on a locked file** (#821): `rmSync(..., { force: true })` only swallows "it wasn't there"; on Windows a file another process holds open fails with EPERM/EBUSY. Every one of these six call sites is cleanup — the work they belong to has already finished or failed — so an exception only turns a transient lock into broken housekeeping: `reap` stopping partway while an exiting claude still holds a settings file, boot giving up on installing skills. They all go through `server/infra/fs-cleanup.ts` now and report failure as a return value.
- **Two CRLF line-splitting bugs** (#820): "split external text into lines" was written as `split("\n")` in about 20 places; under CRLF each line keeps a trailing `\r`, poisoning whatever that rule feeds. `parseNumstatLine` produced diff paths like `src/a.ts\r`, so the client requested a diff for a path that does not exist and got nothing; `parseTmuxEnvironment` left an invisible character on every env value. Both moved to a new `server/infra/split-lines.ts`. Four more sites were verified safe by their own `trim`/`JSON.parse` and now carry CRLF cases so that safety cannot be removed silently; the rest were deliberately left rather than mass-rewritten.

### Windows: the spawn paths that had never been tested there

- **The Run menu / launcher PowerShell path** (`powershell.exe -NoLogo -Command`) had only pure argv-shape tests and had never actually been spawned on Windows; it now has 9 real-PTY cases covering quoted JSON, metacharacters, exit codes, and cwd (#820).
- **The codex argv path had no coverage at all**, which matters because `buildCodexArgs` deliberately embeds double quotes for TOML (`-c key="value"`) — if they are lost the value stops being a string. It now round-trips through the `.cmd` shim. The comment in `codex-args.ts` claiming "no shell is involved" stopped being true when #801 put codex behind a `.cmd`, and is corrected.
- **Adversarial argument content**: one spawn passing 20 arguments with the whole argv compared, so a dropped, split, joined, or reordered argument is caught. Leading/trailing whitespace and tabs, embedded quotes, `""`, `^ ( ) [ ] { }`, `& | < >`, `; , =`, `!`, `$` and backticks, runs of backslashes including trailing ones, Japanese, emoji (surrogate pairs), accents. The empty-string argument is its own case, since dropping it shifts every later flag onto the wrong value. `%VAR%` is deliberately excluded as a known cmd limitation pinned elsewhere. All green on real Windows; the one failure was a wrong assumption in the test itself (a PowerShell backtick escapes only inside double quotes), now recorded as both behaviors.

### Internals

- **Duplicate code reduced — `server/` and `src/` now share via `common/`** (#826, #827): jscpd's 4 duplicate-code alerts led to the real pattern behind them: values and wire types hand-mirrored between the two sides, even though `common/` is included by **both** tsconfigs and already carried `dirChrome` / `themeColors` / `modelPresets`. The mirroring was self-perpetuating — `firebase.ts` and `firebaseConfig.ts` each carried a comment claiming the server tsconfig cannot reach a shared module, which has not been true since `common/` existed. `firebaseConfig`, `Shortcut`/`ShortcutKind`/`sameShortcut`, `GitStatus`, `LaunchProviderOption`/`LaunchOptions`, the `GhItem`/`PrItem`/`IssueItem` family, and `EMPTY_DIR_CHROME` each have one definition now. `TEXT_EXTS` and `IN_APP_EXTENSIONS` share 45 entries but answer different questions, so only the intersection moved to `SOURCE_CODE_EXTENSIONS` and each side keeps its extras — both resulting sets are byte-identical to before, and `test/common/sourceExtensions.spec.ts` pins the deliberate asymmetries (`.md` routes to the rendered viewer, `.txt` opens in Files, dotfiles are server-only) so the next reader cannot "fix" them into symmetry. `AppRouteDeps` and `HookDeps` restated the same 7 callbacks and now extend one `SessionActivityDeps`; `TerminalCell` reuses the existing `CellChromeButtons` while keeping its own confirming close. Behaviour-preserving throughout, `-344 / +98` lines.
- **Every spec is type-checked now** (#826): `tsconfig.test.json` and `tsconfig.test-server.json` had been missing `test/scripts/**` and `test/*.ts` all along.
- **`CLAUDE.md` and `README.md`** record the `common/` rule that the mirrored copies violated, so the next shared value lands in the right place.

### Dependencies

- `@mulmoclaude/core` 1.3.0 → 1.5.0, `collection-plugin` 1.0.2 → 1.1.1, `google-plugin` 1.0.2 → 1.2.0, `mulmoscript-plugin` 1.1.1 → 1.1.2, `accounting-plugin` / `chart-plugin` / `html-plugin` / `markdown-plugin` → 1.0.3, `form-plugin` 1.0.1 → 1.0.2, `x-plugin` 1.0.0 → 1.0.1, `@mulmobridge/web-push` 1.0.0 → 1.0.1, `@receptron/task-scheduler` 1.0.0 → 1.0.1 (#824).

## mulmoterminal@1.11.1 — 2026-07-26

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.11.1.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.11.1.html))

### Windows

- **A session on an npm-installed Claude Code starts again** (#813, #814): the `--settings` JSON arrived at `claude` with nearly every quote gone — `Error: Settings file not found: {"hooks:{UserPromptSubmit:[{hooks:[{type:command,command:curl` — and the session exited immediately. `--settings` and `--mcp-config` are now written to a file and only the *path* is passed, so nothing claude is launched with contains a quote at all. There is a test asserting exactly that over the argv a real spawn builds. POSIX is untouched and stays inline.

  The diagnosis is worth recording, because the first attempt at it was wrong. The escaping added in 1.9.2 (#801) emits cmd.exe's own `""` doubling, and that is delivered intact — a test now asserts the **raw command line** the shim receives, and it still holds `""hooks""` and `-d @- >/dev/null 2>&1` unaltered. So neither `cmd-escape.ts` nor cmd.exe was corrupting anything. What drops the quotes is the **receiving program**: `""` inside a quoted argument means one literal quote to the Microsoft CRT, and Claude Code's `claude.exe` is a native binary that does not implement that extension. The reporter's own data said so from the start — `\"` worked and `""` did not, in the same shell against the same binary.

  The CI test that had passed was itself the reason this took two rounds: it read the *parsed argv* of its child, and its child was `node.exe` — the most forgiving argv parser on Windows. The one assumption it never checked was its own stand-in for the real target. It now asserts what cmd delivers rather than what node forgives, and carries a shim of both shapes `cmd-shim` generates. Diagnosis credit to @chikara813, who posted the shim's contents and read `cmd-shim`'s source rather than assuming a version difference.

  The escaping rule itself is still wrong for a non-MSVC target and is tracked in #819; after this change the only argument that can carry a quote in a normal spawn is a background chat's initial prompt.

### Tests, docs & dependencies

- **A Windows CI flake removed** (#816, #817): `streamFile.spec.ts` waited 20 ms for real file I/O and asserted an empty buffer when a loaded runner took longer. It now waits for the stream outcome itself, which also catches a request whose bytes arrive but whose response never ends. Test-only change.
- **`CLAUDE.md`** (#815): the repo's agent-facing conventions, in the file an agent reads first.
- `@codemirror/state` 6.7.1, `@codemirror/lang-markdown` 6.5.1 (#818).

## mulmoterminal@1.11.0 — 2026-07-25

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.11.0.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.11.0.html))

### Clicking a file path in terminal output

Terminal output is full of file paths, and clicking one used to do the same thing whatever it was: serve the bytes. A `.md` opened as markdown source, a `.csv` as a wall of commas, a `.ts` as text. Each kind now opens as the thing it is (#808).

- **Markdown renders** (#809): the "another model" help had always said a key belongs in a `.env` — and the Files overlay had always previewed markdown properly — but a clicked `.md` went to the raw route, which serves it as `text/plain`. It now goes to the route the overlay uses. The rendered page also stopped being hardcoded light: it opens in its own tab under a sandbox CSP and so cannot ask the app which theme is on, so it follows the reader's system setting instead of flashing white.
- **JSON is indented, CSV/TSV become a table** (#810): Chrome and Safari show a raw JSON file as one long line. A delimited file becomes a real table with a sticky header that scrolls inside its own box, so a wide one never pushes the page sideways. The CSV parser is written out rather than pulled in — the RFC 4180 rules are small enough to state exactly, and a loose parser silently splits a field in half, which is a wrong table nobody notices. Its output was cross-checked against Python's `csv.reader`, including the case where a quote preceded by spaces does *not* open a quoted field; that agreement is pinned as a test. Unparseable JSON and an unterminated quote both show what the file actually holds rather than an error, since that is exactly when someone opens the viewer.
- **Source opens in the Files view** (#811): a browser tab can only show source as bytes, and the app already highlights and edits it. A clicked `.ts` / `.py` / `.sh` / `.yaml` (about forty extensions) now opens in the Files view instead of a tab — no new dependency, since the highlighting is the editor's own. The alternative was a server-side highlighter, which the sandbox CSP forces, and that means a package for something the app can already do. Highlighting today covers the JS/TS family, JSON and Markdown — the modes `cmEditor.ts` bundles; other languages open as plain text.
- **`/files` gained `?path=`**: the file being edited now rides the URL like the project root already did, so a Files view is linkable and survives a reload.

Images, PDFs, SVGs and HTML keep opening in a tab — the browser renders those better than an editor would.

### Path containment

- **One gate for both file entry points**: the raw route and the browse routes had written the same containment out separately and drifted — the raw one expanded a leading `~`, the browse ones did not. It never mattered while every clicked path went to the raw route; sending source files to the browse routes made it reachable, so a line printing `~/proj/src/main.ts` would have opened onto a 403. `resolveContained()` in `files/pathContainment.ts` is now that gate, and both call it. Containment itself is unchanged: a tilde expanding outside the base is still refused, as are `..`, an absolute path, and a symlink leaving the base.

## mulmoterminal@1.10.0 — 2026-07-25

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.10.0.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.10.0.html))

### Configuration

- **`npx mulmoterminal` now reads the `.env` in the directory you run it from** (#795, #806): the "Running a session on another model" help says a key belongs "in the shell that starts MulmoTerminal, or a `.env` beside it". That was true of a dev launch and false of every real one — `yarn server` passes `--env-file-if-exists`, the npx launcher never did, so a key written into `.env` never reached the server and the provider stayed unusable with nothing to explain why. The launcher now passes the flag with an **absolute** path: its spawn runs with `cwd` set to the package directory, where a relative `.env` would be looked for inside `node_modules` and quietly not found. The file is read from where the command was typed, not from the workspace — the two are the same directory unless `--cwd` says otherwise, and there the shell's directory is what the help promises and what the user can see.

  Two behaviours were measured rather than assumed, since both decide what a key ends up being, and both are pinned as tests that spawn the real `node`: a name already set in your shell is **not** overridden by `.env`, and with several `--env-file` flags the last one wins. Note that `.env` values reach the `claude` / `codex` sessions too, since a session inherits the server's environment — already true of a dev launch, now stated in the README instead of left to be discovered.

### Windows

- **One path-containment rule, and the three callers it was broken in** (#802, #803): `target === base || target.startsWith(base + path.sep)` was hand-rolled in eight places, plus a ninth doing the same job with `===`. Six were safe only by construction — the target is derived from the base with `path.resolve(base, rel)`, so the prefix is the same bytes — and every place where the two sides came from *different* sources was wrong on Windows. `worktreeTask` resolved the cwd but not the root, so `C:\home\u\…` was compared against an unresolved `\home\u\…` and never matched (this was the daily Windows job's standing failure). `authorizedServingBase` compared a browser-supplied directory against stored session cwds with `===`, so a differently-cased spelling of one directory refused raw file serving. `isManagedWorkspace` did the same against `os.homedir()`, so a differently-cased workspace silently skipped preset/help seeding.

  `server/infra/path-within.ts` now owns the rule — both sides resolved, case folded on win32 only (a case-sensitive APFS volume is a supported setup, and widening a containment guard on a guess is the wrong direction), and the separator boundary kept so `…/project-old` is not inside `…/project`. `platform` is a parameter, so both arms are checkable from any host: `path.resolve` is itself platform-dependent, which is what broke. `isManagedWorktree` keeps its deliberate asymmetry through `isStrictlyWithin` — the worktrees root holds worktrees but is not one, so a delete aimed at the root must not pass.

- **The Windows CI job is green for the first time**: with the above fixed and the `fs.watch` reload case skipped there (it passes on one Node version and fails on the other for the same commit, and a job that is red half the time hides the regressions it exists to catch), `windows-daily` passes on Node 22 and 24. A red run now means a real regression.

- **`docs/windows-gotchas.md`**: the traps this repo has actually hit, each with where the fix lives — `CreateProcessW` running PE images only, node-pty's exact-name PATH lookup and its empty error message, cmd.exe's second parse of the command line, `path.resolve` drive qualification, case folding, 8.3 short paths, and env-name casing. A test file already pointed at this document; it did not exist.

### Docs & dependencies

- **The terminal scrollback / selection FAQ entry was wrong** (#782, #805): it blamed a "renderer generation mismatch", which the investigation ruled out. The cause is that tmux owns the scrollback and splits by cell type — a shell cell keeps real history in the main buffer and can be drag-selected, while a Claude/Codex cell runs on the alternate screen with `history_size = 0` and redraws its own transcript, so its scrolled-off history cannot be drag-selected in **any** terminal (VS Code and iTerm included). The OSC 8 half of the entry was fixed in 1.9.1 and is dropped. The practical workaround — redirect long output to a file and open it in the browser viewer — is now written down.
- Dependency bumps (#807): `@mulmoclaude/*` plugins to 1.0.2 / core 1.3.0 / mulmoscript-plugin 1.1.1, `@mulmoclaude/x-plugin` and `@receptron/task-scheduler` and `@mulmobridge/web-push` to 1.0.0, `mulmocast` 2.9.2.

## mulmoterminal@1.9.2 — 2026-07-25

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.9.2.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.9.2.html))

### Windows

- **npm-global installs spawn too** (#798, #801): 1.9.1 fixed the Claude Code installer's shape (`claude.exe` on PATH). This covers the other one — `npm i -g` leaves only `claude` (a shell shim), `claude.cmd` and `claude.ps1`, with no `.exe` at all. `CreateProcessW`, which node-pty ultimately calls, runs PE images only, so both variants of that install failed: the `.cmd` alone never satisfies node-pty's existence gate (`File not found: `, empty), and with the extensionless shim the gate passes but `CreateProcess` then looks for a `claude.exe` that isn't there (`Cannot create process`). A batch target now runs under `cmd.exe /d /s /c`, decided in the same single place as 1.9.1's fix, so `claude`, `codex`, `tmux` and the launcher all inherit it. Setting `CLAUDE_BIN` to an explicit `.cmd` path — the workaround #794 documented — is wrapped as well.

  Two things are deliberate here. `.exe`/`.com` still wins across the **whole** PATH before any `.cmd` is considered, rather than cmd.exe's per-directory order: an install whose shim sits in an earlier directory than its real `.exe` runs the `.exe` today and must not silently gain a parsing layer. And the argument escaping is cmd's, not the CRT's — `\"` does not escape a quote for cmd, it *ends* the quoted run and hands the rest of the argument to the parser, which is the injection this has to prevent. Every argument is quoted, internal quotes doubled, a trailing backslash run doubled, and NUL/CR/LF rejected outright rather than mangled. `%VAR%` expansion remains (cmd has no escape for it inside quotes) and is pinned as a test; rejecting every argument containing a percent sign would break ordinary prompts, and substituting our own child's environment into its own argument is a correctness wart rather than a privilege boundary. Rust hit the same wall in CVE-2024-24576, and Node answered CVE-2024-27980 by refusing to spawn `.cmd` without a shell at all.

  The escaping is verified empirically, not on paper: the Windows CI job builds a shim shaped like npm's (`node "…cli.js" %*`) and asserts the child's `process.argv` matches what was passed — JSON payloads (the real `--settings` / `--mcp-config` shape), `& | > ^ ( )`, embedded quotes, a trailing backslash, CJK, `50% done` — plus exit-code propagation through the extra cmd.exe process. Off Windows the resolution is inert: the same name, the same argv array, and no filesystem probe at all, pinned by its own test.

## mulmoterminal@1.9.1 — 2026-07-25

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.9.1.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.9.1.html))

### Windows

- **Sessions start on Windows again** (#794, #799): every `claude` session failed with `File not found:` — nothing after the colon — while Codex sessions on the same host worked. node-pty gates each Windows spawn on its own PATH lookup (`src/win/path_util.cc`, `get_shell_path`), which compares file names **exactly** and never appends an executable extension, so a bare `claude` misses the `…\.local\bin\claude.exe` that the official installer produces and the failing path is the empty string. The name is now resolved to an absolute `.exe`/`.com` inside `spawnPty()` — the one function every PTY spawn goes through — so `claude`, `codex`, `tmux` (which has no `*_BIN` override of its own, and needed an extensionless copy of `tmux.exe` as a workaround) and `powershell.exe` are all covered at once. Only PE images are ever substituted: node-pty launches through `CreateProcessW`, which cannot run a `.cmd`, a `.bat` or an extensionless shell shim, so resolving to one would break the spawns that work today — that is exactly why Codex worked, its extensionless shim satisfied the gate while a `codex.exe` elsewhere on PATH was what actually ran. When nothing resolves, the bare name is passed through unchanged, so hosts that work today are untouched. The rule is covered by 16 pure tests on every OS, and the Windows runner now spawns a real PTY from a bare name and pins the upstream node-pty behaviour so a future fix there is noticed. npm-global installs that ship only a `.cmd` still need a `cmd.exe` wrapper and are tracked in #798.

### Terminal

- **OSC 8 hyperlinks are clickable again** (#783, #785): links in terminal output — Claude's statusline `PR #NNNN`, for one — did nothing when clicked. The cause was not the front end: **tmux was stripping OSC 8**, since it only forwards advanced sequences when the outer terminal is declared to support them (the same shape as the existing OSC 52 `Ms` override). `set -as terminal-features '*:hyperlinks'` is now written into our isolated tmux config and applied live to an already-running server. The browser side gained an xterm `linkHandler` that opens `http(s)` links directly instead of raising a `confirm` dialog.
- **Source and text files open in the browser instead of downloading** (#785): the raw-file route now serves `.md`, `.ts`, `.js` and friends as `text/plain`, so a file link from the terminal previews inline. Images, PDFs and media are unchanged, and unknown extensions still download.
- **Developer notes for the terminal stack** (#785): `docs/terminal-notes.md` records the xterm/addon version constraints, which behaviours come from which setting (with the issue that introduced them), the tmux passthrough rule, and a regression checklist to walk before an xterm upgrade.

### Support & docs

- **A bundled `/mulmoterminal-bug-report` skill** (#793, #797): its goal is to get the user unstuck, not to file issues. It hears out the symptom one question at a time, checks whether the behaviour is configuration or by design by **reading the real config, schema and version** rather than guessing, searches existing issues (a fixed-but-outdated version ends in an update instead of a report), and only then collects the environment — keys masked, full preview and consent before posting. Its `faq.md` is an index that deliberately stores no values, only config keys and source paths, and CI verifies every entry still points at a key and a file that exist.
- **npx cache corruption troubleshooting** (#735, #796): the `ERR_MODULE_NOT_FOUND` startup failure caused by an interrupted first `npx` install is now documented in the README and the docs landing page, so it is reachable by search rather than only from the changelog and the launcher's own hint.

### Dependencies

- `concurrently` 10.0.3 → 10.0.4, `eslint` 10.7.0 → 10.8.0 (#800).

## mulmoterminal@1.9.0 — 2026-07-25

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.9.0.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.9.0.html))

### Phone / remote host

- **`getTerminalScreen` now carries the session's identity** (#786, #789): the response ships `cwd`, `branch`, `summary` (the AI header title) and `prompt` (the last meaningful user prompt) beside `screen` and `suggestion`, so the phone's per-session view (receptron/mulmoserver#107) can head the terminal with what the grid cell shows. Every field is optional and a value the host cannot answer is omitted key and all — the response is written to a Firestore command doc, which rejects `undefined`, and a blank labelled row on the phone would read as "no branch" rather than "not known". The metadata read runs concurrently with the screen capture (the branch lookup shells out to git), and a failure there costs the metadata, never the screen. A session that outlived a host restart has no PTY left, so it sends the screen alone, exactly as before.

### Grid cells

- **The expand ⤢ and close ✕ buttons look the same in every cell again** (#787, #788): in the launcher and command cells they rendered as browser-default buttons — a grey box with a rounded border, stretched vertically — while the Claude cell's were flat icon buttons and the ◀ ▶ beside them were fine. The cause was neither CSS nor the theme: `CellChromeButtons` renders a fragment root (two `<button>`s) and had no `<style>` of its own, so it carried no scope id at all — Vue hands the parent's scope id to a single root element only — and the shared, scoped `.cell-btn` / `.cell-close` rules matched nothing.
- **The shared cell chrome is now Tailwind utilities** (#791, #792): `cellChromeBase.css`, `cellChrome.css` and `CommandCell`'s own scoped block are deleted; their declarations live as utility strings in `cellChromeClasses.ts`, applied on the elements, so styling reaches a fragment-root component by construction. The `cell-*` class names stay as state and query hooks, carrying no styling. The status dot's pulse — the one thing a utility cannot express — moved into the Tailwind theme as `animate-cell-pulse`. Equivalence was verified by rendering every converted element twice, once with the deleted CSS and once with the new utilities, and diffing `getComputedStyle`: identical apart from an invisible border colour, `rounded-full` vs `50%` on a square dot, and the intended keyframes rename.

### Docs & dependencies

- **Why the canvas renderer is there, in the source** (#790): the `@xterm/addon-canvas` load site now records why it was introduced (the DOM renderer's CJK glyph metrics drift long Japanese lines off the right edge) and the trap that comes with it — the addon is an xterm-5 peer while the app runs `@xterm/xterm@6`, the prime suspect behind the selection-autoscroll / scrollbar (#782) and OSC 8 link-click (#783) regressions. Comments only; no behaviour change.
- **Deduplicated `@mulmoclaude/core`** (#784): `@mulmoclaude/mulmoscript-plugin` 1.1.0 requires core `^1.2.0`, which installed as a nested duplicate beside the root's 1.0.1. The root now takes `^1.2.0` and the lockfile is deduped so a single copy is hoisted — core carries backend service singletons and a native duckdb binding, where a duplicate is not harmless.
- `docs/styling.md` gained two gotchas learned here: a fragment-root component gets no scope id (so scoped CSS silently misses it), and two utilities for one property on one element are resolved by Tailwind's output order — compose one complete string per state instead.

## mulmoterminal@1.8.0 — 2026-07-25

### Terminal input & keyboard

- **Configurable submit / newline byte mapping** (#772): whether Enter *submits* or inserts a *newline* is decided by Claude Code from the received bytes, and that mapping is environment-dependent. A new global `terminalSubmit` setting (`"cr"` default, or `"esc-cr"`) selects which byte submits. It is honored across the browser keyboard, the phone remote-view submit, and GUI-originated sends (header `run:"input"`, skill invocation, the worktree commit prompt), and is scoped to **Claude sessions only** — shell/codex/command cells always submit with a plain `\r`, since `ESC+CR` is Alt+Enter to a shell. IME candidate-confirm Enter is never intercepted. The default `"cr"` is byte-for-byte the previous behavior. Documented in the [Configuration guide](https://receptron.github.io/mulmoterminal/guide/en/config.html#terminal-submit).
- **Clickable file paths in terminal output** (#778): file paths in output are linkified and open a browser preview via the raw-file route, scoped to the session's live cwd (`?cwd=` constrained to live session dirs).
- **Larger scrollback after reattach** (#776): the PTY replay buffer was raised (64 KiB → 1 MiB) so roughly 1000 lines of scrollback survive a reconnect.

### Header & grid

- **Richer default header buttons** (#775): the built-in starter set now adds 📁 browse files, 🖥 new terminal here, 🔗 this branch's PR (git repos, only when a PR exists), and 🌐 open on GitHub — alongside the existing insert-path / reveal. Setting `buttons` at any level still replaces the whole default set; this is now spelled out in the docs.
- **Zoomed-grid view-toggle placement** (#769, #771, #774): when a cell is expanded, the view-toggle no longer covers the cell's ✕ or the Settings button — it moved into the global header and sits at the right end next to Settings.
- **User-guide help links** (#770): the empty grid and the settings modal now link into the user guide.

### Worklog

- **Worklog header shortcut** (#765): a `#worklog` shortcut added to the grid view's right-hand icon group.
- **Weekly worklog pages indexed** (#773): weekly worklog pages register in `index.md` with a `#worklog` tag, so each page appears under the worklog filter.

### Fixes & docs

- **Phone terminal view lists grid sessions only** (#767).
- **Dev-server watch test flake on Windows** (#777): resolved an `fs.watch` flake by re-touching until restart.
- **Cross-repo PR/Issue view guide** (#763): new ja/en guide page.

## mulmoterminal@1.7.2 — 2026-07-24

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.7.2.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.7.2.html))

A hardening release: a repo-wide code review turned up a family of real bugs across the server, the plugin runtime, the remote-host (phone) channel, and the git/worktree tooling. Each fix ships with a regression test.

### Server / backend

- **git worker deadlock & encoding** (#754, #743): `git()` never drained stderr, so a chatty `git worktree add` (git-lfs smudge errors filling the 64 KB pipe) deadlocked and wedged the worktree-create queue; stderr is now drained. Process output is decoded once so a multibyte UTF-8 character split across pipe chunks isn't corrupted (Japanese PR titles / branches / commit messages), and worktree diffs pass `-c core.quotePath=false` so non-ASCII paths read as themselves instead of octal escapes.
- **stream & external-call error/timeout gaps** (#755, #744): `GET /api/files/raw` and the `/artifacts/html` preview piped a read stream with no `error` handler, so a file that vanished or turned unreadable between stat and open crashed with an uncaughtException and hung the request; both now return 500 (or abort cleanly). Gemini image generation gained an abort timeout.
- **plugin fetch** (#757, #745): `allowedHosts` compares on hostname (a `localhost` pin now accepts `localhost:8080`), a caller-supplied AbortSignal is honored, the timeout covers the response body (not just the headers), and a redirect can't land the plugin on a host outside its pin.
- **startup, tmux, and mutate** (#759, #747): the launcher's readiness poll no longer forks on timeout into duplicate banners / browser tabs; `tmux cleanup-orphans` spares a session another mulmoterminal process is attached to; and a mobile-view edit whose (thumbnail-inlined) response exceeds the byte budget is reported as applied rather than a 4xx that showed the edit as failed and kept stale data.

### Remote host (phone) channel (#760, #746)

- Staged uploads are deleted only after the chat spawns, so a spawn failure (e.g. a missing provider token) leaves them intact for a retry; `Content-Type` parameters (`text/plain; charset=utf-8`) now map to the right extension instead of `.bin`; a leading UTF-8 BOM no longer hides a `SKILL.md`; attachment filenames use a full UUID (no 32-bit birthday collision that `rename()` would silently overwrite); and expired-command cleanup keeps its never-throw contract when a doc has no params.

### Worktree tooling (#762, #748 follow-up)

- `git diff <base>` no longer errors ("ambiguous argument") when a file is named after the base branch; re-running "create PR" opens the existing PR instead of the compare page; and removing a worktree deletes its branch even when the given path isn't realpath-canonical.

### Bundle of minor fixes (#761, #748)

- Model-preset context-length typo (`512_288` → `524_288`) and user-model dedup; empty upstream errors no longer narrate as a bare "Done"; a transient `gh` failure isn't cached as "no PR" for the TTL; the shipped config JSON Schema no longer requires all ~23 palette keys (a single-color write validates); plugin dispatch goes through a `Map` (a tool named `constructor`/`__proto__` 404s instead of resolving through the prototype chain); and a malformed/multi-range `Range` header is ignored (full 200) rather than answered 416.

### Other

- **npx cache recovery hint** (#736, #735): an npx install aborted mid-unpack leaves a half-unpacked cache entry that crashes the backend at boot with `ERR_MODULE_NOT_FOUND`; the launcher now detects that and prints an OS-appropriate, shell-quoted removal command so the fix is one copy-paste away.
- **dev backend auto-restart on crash** (#734): the dev supervisor restarts the backend on any crash so tmux-backed terminals self-heal, and watches `common/` and `bin/` (not just `server/`) for reload.
- **file drop no longer navigates away** (#752, #750): dropping a file anywhere in the window no longer replaces the page with the file.

## mulmoterminal@1.7.1 — 2026-07-24

> 📘 **[Setup guide for this release](https://receptron.github.io/mulmoterminal/guide/en/v1.7.1.html)** — written at release time. ([日本語](https://receptron.github.io/mulmoterminal/guide/ja/v1.7.1.html))

A same-day patch undoing two 1.7.0 regressions and fixing a couple of terminal bugs.

### Regressions fixed

- **Grid resume picker lists all sessions again** (#758, reverts #724): 1.7.0 filtered the grid's empty-cell resume picker to grid-launched sessions only, so sessions started in the normal terminal / a plain `claude` disappeared from the grid picker. The picker again lists every session in the directory. (The chat sidebar's older behavior is unchanged.)
- **Wheel scrolls the terminal instead of spinning input history** (#738, #737): after the #729 mouse-tracking change, scrolling a zoomed terminal cycled the input history instead of scrolling the transcript. The wheel now scrolls; keyboard ↑/↓ still cycles history.

### Fixes

- **Corrupt `config.json` no longer wipes every setting** (#751, #741): if `config.json` was malformed, the next settings save discarded all existing settings; a corrupt file is now handled without data loss.
- **Codex session status tracking** (#753, #742): an interrupted turn could leave a codex cell stuck "working," and a deleted skill's mirror could linger.
- **tmux OSC 52 clipboard passthrough** (#749, #740): the tmux conf's double-quoting dropped `\E`, breaking clipboard copy from inside tmux.

### Docs

- **Animated hero GIF at the top of the README** (#756).

## mulmoterminal@1.7.0 — 2026-07-24

A resilience-and-cockpit release: one uncaught error can no longer take down every terminal, the cockpit roster gained reordering, shared directory-colored headers, auto-sort and proper scrolling, and the docs were audited end-to-end against the implementation — with the guide's highlights (roster, phone push, worktrees) now front and center.

### Reliability

- **One uncaught error no longer disconnects every terminal** (#732): the backend had no process-level `uncaughtException`/`unhandledRejection` guards and no `ws` socket error handler, so a single dropped client (`ECONNRESET`) could kill the whole server — every terminal's WebSocket died at once and, under `node --watch`, stayed dead. Process guards now log and survive, and a socket-error logger at the `handleUpgrade` choke point keeps one dropped client to one dropped client.
- **Terminal selection no longer sprays mouse-report noise** (#730, #729): selecting text in a cell whose program enabled mouse tracking could inject escape sequences into the input; selection now suppresses the reports.
- **Grid resume picker lists only grid-launched sessions** (#726, #724): externally started sessions (e.g. a dev terminal) no longer appear in an empty cell's resume list.

### Cockpit roster

- **Reorder rows from a ⋮ menu** (#708, #707): in manual sort mode each roster row gets a move-up/down menu.
- **One header for roster rows and strip thumbnails** (#711, #710): both render the shared `CockpitHeader`, so the directory's configured header color always applies.
- **Auto-sort reaches the roster** (#721, #720): the side list orders by attention the same way the grid does.
- **The roster scrolls instead of squishing** (#723, #722): many sessions now overflow into a vertical scroll rather than crushing rows.
- **`event` and `workPhase` on the session activity doc** (#728, #727): the activity doc now says whether a waiting session is blocked vs done, and whether a working one is planning vs editing — with a bounded tracker feeding the roster's status words.

### Tests & internals — #611 series

- **Decisions extracted from I/O and pinned by tests** (#712, #713, #714, #715, #716, #717, #718, #719): the Settings cost formatter, staged-attachment storage-id guard, terminal-input sanitize + clear-box gate, per-key TTL cache, remote attachment ingest ordering/failure safety, remote-host collection pagination, attachment path/naming rules, and the draft-vs-autorun decision are now pure, injected, and covered.

### Docs

- **Mobile push setup split by platform** (#731): the notifications guide now installs the PWA first on iPhone (an iOS 16.4+ requirement) and keeps the in-browser flow on Android; the README links both guide languages up top.
- **Full docs-vs-implementation audit** (#733): ~20 stale claims fixed — the 4-state status colors (amber is input-waiting only; a finished turn shows a blue ring), pushes fire even for the viewed pane and also on blocked turns, `cwdPresets` takes `{label, path}` objects, Run scripts launch in a spare cell, the 27 built-in provider models require `id: "openrouter"` — plus previously undocumented features (cockpit roster, PR-phase badges, ⇄ Exchange, model picker, in-app views) and new "Highlights" sections with real screenshots.

## mulmoterminal@1.6.0 — 2026-07-23

A large release: local models via Ollama, a provider/model picker when launching sessions, the first automatic cross-terminal review round, and update-awareness in the web header — plus a broad sweep of reliability fixes.

### Local models & backends

- **Run against a local Ollama model** (#692, #655): `claude-ollama` launches Claude Code against a local Ollama model, and a session can target it.
- **Pick a provider and model when launching** (#584, #579): choose the provider/model at launch, and run a directory's sessions on a chosen Anthropic-compatible backend.

### Codex sessions

- **Working / done straight from the rollout** (#582): a codex cell is flagged working and done by reading its rollout's turn boundaries.

### Cross-terminal review — #550 Phase 3

- **One automatic exchange between two terminals** (#595): hand a turn to a sibling terminal, wait for its answer, and relay it back — with a stop control, and without quoting the asker's own words back to them.

### Update awareness

- **Update-available badge in the web header** (#677): the header shows when a newer version exists; click it to see the exact update command.
- **git-clone users are told about updates too** (#654), not only npm installs.

### Terminal & grid

- **Ask before a second instance** (#653): starting a second instance now prompts instead of refusing.
- **Grid expand/collapse animations** (#682): every cell flips on expand/collapse (not just the zoomed one), filmstrip cells slide into place alongside the zoomed one, and each roster row shows a coloured status+dir header bar.

### Reliability

- **Stale out-of-order responses no longer overwrite live state** (#620 family, #673): a family of races where an in-flight GET's answer clobbered a newer live update — session feed, notifications, grid activity, the resume list, grid meta seeds, terminal usage badges, and the git-status chip — each fixed and pinned with a test.
- **Cross-process staleness in shared files** (#672, #705): two servers sharing one `~/.mulmoterminal` no longer drop each other's attention state, and a non-owning server re-reads a session's tool history instead of showing a stale copy until restart.
- **No orphan PTY on `/ws/run`** (#671): a viewer leaving during command resolution no longer leaks a shell process nobody reaps.
- **Preset models dedupe case-insensitively** (#674) so a differently-cased entry doesn't appear twice in the picker.

### Under the hood

Most of this release's ~119 merged PRs are internal refactors — an inventory that extracts I/O-buried decision rules into tested pure functions, and the completion of the `server/index.ts` split — and change no behaviour. They are deliberately not itemised.

## mulmoterminal@1.5.0 — 2026-07-22

Reading a terminal session from your phone landed in 1.4.0; this release makes it usable — you can type into a session, tap the agent's own suggestion, and get told when a session is *blocked* rather than only when it finishes.

### Your phone can drive a terminal session

- **Type into a live session** (#445, #446): send a line to any session attached on this host, framed as a bracketed paste with the Enter as a separate write so Claude's TUI doesn't drop it. Sends are chained per session, so two overlapping ones can't interleave into one merged command.
- **Send only what you typed on the phone** (#572, #573): a draft left in the input box on the host used to be submitted merged with the phone's text, with no separator — "yes I already typed this" + "ok" arrived as `yes I already typedthisok`. The box is cleared first now. Which key was measured, not assumed: Ctrl-U and Ctrl-A/Ctrl-K clear only the current *visual* row and leave a wrapped draft behind, Esc does nothing to it, and Ctrl-C empties it whole — riding in the same write as the paste, and a no-op on an already-empty box. The clear is withheld wherever the host can't vouch for the session: mid-turn Ctrl-C would interrupt the turn, in a shell it would kill whatever is running, and an absent activity record means "nobody has reported yet", not "idle".
- **Tap the agent's own suggestion** (#563, #565): Claude offers a follow-up prompt as dim ghost text you accept with Tab. Colour doesn't survive a capture, so on the phone it read as text already typed that nothing would send. The host now captures the pane *with* escapes, normalises it into rows carrying each row's dim run, and returns the suggestion beside the screen. A row qualifies only when everything past the caret is dim, so a real draft is never offered back.
- **The phone knows what each session is running** (#447): claude, codex or shell, so it can offer input that suits it instead of putting `ls` in front of an agent — and "unknown" stays distinguishable from "shell" rather than being guessed.
- **The screen follows the session** (#439, #442): the host publishes a revision to Firestore on every real transition, so the phone refreshes on its own instead of waiting to be asked.

### Notifications

- **Pushed when a session is blocked, not only when it finishes** (#472, #474): a permission prompt or a question is exactly the case where answering from your phone unblocks work, and you couldn't know about it otherwise.
- **A tap opens the session it came from** (#440, #443, #457): the push carries the session id *and* the host id, so it no longer lands on the host picker.
- **The body says what the agent did** (#549): the finished-turn push carries the reply itself — collapsed to one line, markdown flattened, links reduced to their text — instead of a generic "done".

### Hand a turn from one terminal to another

- **Pull another terminal's last turn into this cell** (#550, #566, #574, #576): take a sibling session's previous turn and continue it here, without a round trip through the clipboard.

### Reliability

- **Windows** (#478, #480, #485, #561): portable worktree / slug / temp handling, platform-agnostic dir-config write targets, and a Claude project-directory encoding that now matches upstream — that last one had been making `--resume` fail *silently*.
- **Scheduled runs no longer leak tmux sessions** (#541, #545): a scheduled session's tmux session is reaped along with it.
- **Sandbox spawns refresh the host Keychain token first** (#492, #494).
- **Launcher environment** (#449, #458): package-manager launcher env is sanitized before a PTY spawn, and PATH entries are matched on their last segment.
- **Theming**: command / launcher grid cells follow the app theme (#468), Settings warnings render red (#523), and global CSS sits in `@layer base` so utilities apply (#535).

### Under the hood

Most of this release's 115 merged PRs are internal and change no behaviour — the app's styling moved to Tailwind, `server/index.ts` was split into routed modules, and a long run of de-duplication landed. They are deliberately not itemised.

## mulmoterminal@1.4.0 — 2026-07-20

A phone can now view one of this host's terminal sessions, the cockpit roster gained workflow phases, and the output buffer no longer corrupts the screen restored on reattach.

### Features

- **View a terminal session from your phone** (#435, #436): two new remote-host handlers, `listTerminalSessions` and `getTerminalScreen`, let the mulmoserver PWA pick one of this host's sessions and read its current screen. Registering the handlers is enough to advertise the capability — presence derives it from the handler table — so no protocol change was needed. Screens come from `tmux capture-pane` where available (works while detached, survives a host restart) and fall back to rendering the session's buffered output through `@xterm/headless` for hosts without tmux, non-persistent spawns, and the race where a session ends mid-read. Both paths return plain text. The picker filters by the same resumable rule the orphan cleanup uses and drops sessions the host can no longer name unless they are live — the transcript-on-disk rule alone yielded 67 rows, 62 of them bare UUIDs, on the author's machine. Requires the companion UI, receptron/mulmoserver#71.
- **Workflow phases in the cockpit roster** (#428): the grid's zoom + list roster now shows where each agent's branch stands alongside its activity state.
  - **#429** — `server/git/prPhase.ts`: a pure `derivePrPhase` over `gh pr list` output (`none` / `draft` / `ci-failing` / `changes-requested` / `ci-running` / `ready` / `merged` / `closed`), a 30 s cache keyed by repo+branch, and `GET /api/pr-phase?cwd=`. No UI change.
  - **#430** — renders the phase beside each roster row, so a wall of parallel agents shows which are in review, waiting on merge, or merged.
  - **#431** — splits `working` into planning vs implementing from a pure `classifyWorkPhase(recentTools)`: mutation tools (Edit/Write/NotebookEdit) mean implementing, read/search-only means planning, Bash is neutral.

### Fixes

- **Output buffer truncation corrupted the restored screen** (#434): the 64 KiB tail was sliced by character count, so a cut could land inside an escape sequence and leave orphaned parameter bytes rendering as literal junk (`5;196m`) at the top of the screen restored on reattach. The shipped fix decides from the text that was *discarded* — it finds the last ESC before the cut and checks whether that sequence closed before it — rather than pattern-matching the retained side, which also matched ordinary text and silently corrupted it (`"5 files pending"` → `"iles pending"`, `"/api/v1/resource"` → `"pi/v1/resource"`). Two further bugs fell out of the rewrite: a clean cut now keeps every retained byte, where the earlier version resumed at the next newline or ESC and discarded the head of the tail even when nothing had been split; and a split OSC string is cut at BEL/ST rather than the first `0x40-0x7E` byte. The search for the opening escape spans the whole discarded prefix rather than a fixed window — this host enables OSC 52 deliberately (the `Ms` terminfo override forwards Claude Code's auto-copy to the browser clipboard), so kilobyte base64 payloads are a designed-for case and a 64-byte window lost the introducer, leaking base64 onto the screen.

### Chores

- **`@mulmoclaude/core` `^0.22.1` → `^0.23.1`** plus collection/google/mulmoscript plugin bumps (#432). A workspace-compatibility update rather than a routine one: a core older than 0.23 skips `dataSource` schemas at discovery, so CSV-backed collections created in MulmoClaude did not appear here at all.
- **`@mulmoclaude/core` `^0.23.1` → `^0.25.1`** and a port of record I/O onto the CollectionStore seam (#433). MulmoClaude can now create `storage: sqlite` collections whose records live in a single SQLite file rather than per-record JSON; the raw `readItem`/`writeItem`/`deleteItem` calls these backends used wrote to a phantom `dataDir`.
- **`@mulmoclaude/collection-plugin` `^0.13.2`** (#437): fixes outside-click dismiss for dropdown menus inside PluginFrame's shadow root, where `ref.contains(event.target)` is always false at document level because the event target is retargeted to the shadow host.

### Documentation

- **Screenshots in the README** (#438): seven images with end-user captions, taken from the Zenn guide. The README previously had no images at all.

## mulmoterminal@1.3.1 — 2026-07-18

### Chores

- **Dependency updates** (#427): `@mulmoclaude/collection-plugin` `^0.11.1` → `^0.12.0` (requires `@mulmoclaude/core@^0.23.0`, matching the current pin, so a single core copy still resolves), `@mulmoclaude/mulmoscript-plugin` `^0.2.1` → `^0.2.2`, and `@tailwindcss/vite` + `tailwindcss` `^4.3.2` → `^4.3.3`. No behavioural change.

## mulmoterminal@1.3.0 — 2026-07-18

Google integration matured end to end (OAuth + Calendar + broker, plus a Calendar extension for non-primary calendars and colours), dead-code / duplication detection added to CI, a symlink-escape hardening, and a large test-suite reorganization.

### Features

- **Google integration, end to end.** Link a Google account (local loopback OAuth, token shared with MulmoClaude) and drive Calendar from the chat `google` tool, the phone's `google.calendar.*` commands, and the mulmoserver broker: initial OAuth + Calendar + a PluginRuntime host for factory-style plugins (#389), host-neutral link guidance (#390), an npm two-copies fix so the published package resolves a single `@mulmoclaude/core` (#415), broker-based authentication (#421, tests #424).
- **Google Calendar extension — non-primary calendars + colours** (#426): `createEvent`/`listEvents` gain `calendarId` (default primary) + `colorId`, plus new `google.calendar.listCalendars` and `google.calendar.colors` commands, following `@mulmoclaude/core@0.23.0` / `@mulmoclaude/google-plugin@0.3.0`. **Existing links must re-authorize** (Settings → Google account → Unlink → Sign in, or `mulmoterminal google login`) for the new calendar-list / colour read scope; primary-calendar event read/create keeps working without re-linking.
- **jscpd copy/paste duplication detection** reported to Code Scanning (#405), later extended to also scan `.vue` files (#422).
- **knip cross-module dead-code detection** in CI (report-only) (#420).

### Fixes

- **FileOps symlink-escape hardening** (#416): the plugin containment guard now resolves symlinks (including dangling ones) so a planted symlink can't read/write outside a plugin's rooted dir.
- **Repaired broken imports in relocated test specs** (#418) that had turned main red.

### Refactors / Chores

- **Shared `THEME_COLOR_KEYS` across the server/client build boundary** via a new `common/` dir, shipped in the published package (#423).
- **Deduplicated the gh issue/PR normalizers** (#422) and added shared error-handling / spawn utilities (#409).
- **Test-suite reorganization**: moved every `*.spec.ts` from beside its source into a dedicated `test/` tree mirroring the source layout — bin, server/{config,agents,backends,files,git,session,infra}, src/{components,composables,router,utils} (#395, #396, #397, #398, #401, #402, #403, #404, #406, #410, #411, #412, #413, #414).
- **Housekeeping**: untracked accidentally-committed local config artifacts and gitignored them (#419); gitignore MCP / Playwright config (#393).

## mulmoterminal@1.2.0 — 2026-07-16

One-command first-run setup (`npx mulmoterminal init`), a bigger zoom hit-target in the grid, a server-directory reorg, and dependency updates.

### Features

- **`npx mulmoterminal init` — idempotent first-run setup** (#381): checks your environment (Node ≥ 22.9, the `claude` CLI, plus optional `tmux` / `gh` / `codex`), seeds the launcher's working-directory presets from the projects in your Claude Code history (reads each transcript's real `cwd`, keeps only dirs that still exist), and writes `~/.mulmoterminal/config.json` — preserving your other settings. Re-run any time; `--dry-run` previews without writing. When `claude` is installed it can hand off to the `/mulmoterminal-config` skill.
- **Zoom a grid cell by clicking its header background** (#378): a larger, easier hit target for zooming a cell in place; the grid also stays zoomed on a neighbour when the zoomed cell is closed (#376).

### Refactors

- **Server reorganized into role subdirectories** (#372, #373): `server/{config,agents,backends,files,git,infra,mcp,session,skills}/` — no behavior change.

### Chores

- **Dependency updates** (#370, #382): refreshed `@mulmoclaude/*` and other packages.
- **Docs / tidy**: the README now leads with the product's value proposition (#375); completed plan files moved to `plans/done/` (#371).

## mulmoterminal@1.1.0 — 2026-07-15

Grid launcher UX (a preset click fills the field and shows resumable sessions), a header Skill menu, reliable tmux teardown on explicit close with a safe orphan cleanup, and a session-summary caching perf win.

### Features

- **Preset dir click fills the field instead of launching** (#361, #362): clicking a directory preset chip in the grid launch form now fills the working-directory field and reveals the "or resume here" session list — so you can resume an existing session (or pick the agent / a worktree / a script) — instead of starting a fresh session immediately. A one-click quick-launch stays on the chip's ▶ button. (#362 also removes a redundant double-fetch of the resume / scripts / worktrees lists on fill.)
- **Header Skill menu** (#365): run a `.claude/skills` skill from a header menu, like the Run menu.

### Fixes

- **Explicit close now kills the tmux session** (#367): closing a cell with ✕ reliably kills its tmux session even when the socket is down or the session was orphaned by a prior server restart — the reap now goes over `POST /api/session/:id/terminate` instead of a socket-only message. Adds `POST /api/tmux/cleanup-orphans` that reaps only non-resumable orphan tmux sessions (never a live / grid / Claude-or-Codex-transcript-backed one); both routes are same-origin guarded. Fixes a tmux-session leak that had accumulated 126 sessions (cleared down to the resumable set on one run).

### Performance

- **Session transcript summary caching** (#369): cache the per-session summary and parse the transcript a single time, cutting redundant re-parsing.

## mulmoterminal@1.0.0 — 2026-07-14

First stable release. Web Push to your phone is now solid end-to-end — it fires for every finished turn (not just background ones), self-heals its RemoteHost connection after a server restart, and shares its send core with MulmoClaude — plus an opt-in cross-clone dev worklog.

### Features

- **Web Push fires on every finished turn** (#357): a push now lands even for the session you're actively viewing, not just background ones. The attention beep keeps its active-pane suppression (you're already looking at it); only the push ignores it.
- **Self-healing RemoteHost session** (#359): after a server restart (dev `--watch`, crash, redeploy) the browser silently re-pushes its parked session on socket reconnect / tab refocus / network restore, so Web Push no longer dies while the UI still shows "connected" — with no manual reload. Previously the re-push only ran on page load.
- **Cross-clone dev worklog** (#352): an opt-in built-in system task (`worklogEnabled: true`, default OFF) periodically summarizes what you built — across every clone of a repo, organized per repository, including decisions discussed-but-not-implemented — into browsable wiki pages, built on the shared scheduler and wiki. The aggregation window is `[lastRunAt, now]`, so nothing is dropped when the machine sleeps past the interval.

### Refactors

- **Shared Web Push send core** (#355): the `sendPush` wire contract now lives in the shared `@mulmobridge/web-push` package (auth injected, no firebase dependency), so MulmoClaude and MulmoTerminal can't drift when mulmoserver changes the contract. Pure refactor — no behavior change.

### Docs

- **Mobile Web Push setup guide** (#350): a new guide page (Japanese + English) covering the terminal side (RemoteHost Connect + the "Notify my devices when a task finishes" toggle) and the phone side (the mulmoserver PWA — same Google account, enable notifications, add to home screen).
- **Dev worklog how-to** (#353): documents enabling (`worklogEnabled: true` in `~/.mulmoterminal/config.json`) and viewing (the "作業ログ 一覧" hub page or the `#worklog` wiki tag).

## mulmoterminal@0.9.3 — 2026-07-14

RemoteHost login now survives a server restart (the session is parked in the browser), which also keeps Web Push working across restarts; plus a fix for the Web Push toggle in the grid view.

### Features

- **RemoteHost login survives a server restart** (#346): the RemoteHost Firebase session is parked in the browser (localStorage) and restored on reconnect, so restarting the server no longer forces a Google re-login — the client silently reconnects from the parked session (case A' of receptron/mulmoserver#50, via `@mulmoclaude/core@0.13.0`'s export/seed-able session controller). This also keeps Web Push working across restarts, since push needs the RemoteHost connection for its notification auth.

### Fixes

- **Web Push toggle wasn't saved in the grid view** (#348): the grid view renders its own Settings modal, which was never wired for the "Notify my devices when a task finishes" toggle — so in the grid it showed unchecked and didn't persist. It now reflects and saves the setting like the single view does.

### Chores

- **Tidy** (#349): moved completed plan files to `plans/done/`.

## mulmoterminal@0.9.2 — 2026-07-13

Web Push notifications when a background task finishes, a native folder picker for launcher working directories, and a set of correctness fixes: cross-instance config safety, attention state restored across a restart, and grid rendering.

### Features

- **Web Push on task completion** (#339, #340): a background session sends a Web Push notification when its task finishes, so you're pulled back even when you're not watching the tab. Hidden/internal worker sessions are excluded from the push.
- **Pick the working directory via an OS dialog** (#334, #335): a cell launcher can choose its working directory through a native folder picker instead of typing the path.

### Fixes

- **Config no longer clobbered across instances** (#337, #338): `POST /api/config` now read-modify-writes `~/.mulmoterminal/config.json`. With several mulmoterminal instances sharing that file, saving settings in one instance could previously overwrite header buttons/chips another instance had written; the save now merges onto the current on-disk config so those edits survive.
- **Attention state restored across a restart** (#342, #343): working / waiting activity is restored on boot so grid cells don't drop to idle after a server restart.
- **Grid cells no longer blank on reattach** (#344, #345): the terminal repaints on reattach / reactivation, fixing blank cells when returning to a grid.
- **Grid focus-zoom clipping** (#331, #332): the focus-zoomed cell is kept on screen so edge characters aren't clipped.

### Chores

- **Tidy** (#333): moved completed plan files to `plans/done/`.

## mulmoterminal@0.9.1 — 2026-07-12

Grid-view release: configurable header action buttons, a text roster ("cockpit") beside the expanded terminal that always summarizes on our side, and attention-signal correctness fixes for off-page and post-restart cells.

### Features

- **Configurable header action buttons** (#319 via #320/#323/#324): the terminal header's action buttons are now config-driven with sensible defaults — a **file-path picker** plus **"reveal in the OS file manager"**, a **"new terminal"** button that opens a `$SHELL` cell adjacent to the current one, and an **"open PR"** button shown only when the current branch has an open pull request.
- **Grid cockpit — text roster** (#325): beside an expanded grid terminal, a dense text roster lists every session — directory, AI summary, current prompt, latest reply, and a word status (running / waiting / done / idle). Click a row to switch which terminal is enlarged; toggle between the list and the old thumbnail strip.
- **Roster self-titling / fresh summaries** (#327): the grid roster now always summarizes on MulmoTerminal's side rather than surfacing a stale externally-written title, regenerating the summary from the current transcript for sessions it didn't launch (unmanaged, resumed, or after a server restart), gated by in-flight and retry-backoff guards.

### Fixes

- **Grid attention signal reaches on-screen cells** (#322, #321): the "waiting for input" attention signal is now surfaced for cells currently on screen in the grid.
- **Off-page and post-restart attention state** (#329, #321): off-page grid-cell attention is routed through `/api/activity`, and blocked/done attention state now persists across a server restart.

### Chores

- **Tidy** (#328): moved the completed plan file to `plans/done/`.

## mulmoterminal@0.9.0 — 2026-07-12

Grid-view–focused release: smoother top-tab navigation (the grid is kept mounted, flicker-free), clearer active-cell feedback, AI-summarized cell-header titles, and live theming — plus several correctness fixes, a config-authoring skill, and docs.

### Features

- **Persist the grid across top-tab switches, flicker-free** (#318): switching top tabs and returning no longer rebuilds the grid. It's kept mounted (`<KeepAlive>`), so you come back to the exact same state — same cells, same zoom, even a half-typed command line — with no re-render, re-fetch, or re-fit. The cell that last held the cursor regains focus automatically, and per-directory palettes are seeded from cache so a returning cell never flashes the default theme for a frame. (Terminal connections already persisted; this removes the visual churn on top.)
- **AI-summarized title in the cell header** (#317, #316): once a session becomes a back-and-forth, the raw last prompt is a poor label. Recent turns are now summarized by a cheap model (Haiku, overridable via `MT_TITLE_MODEL`) into a short AI title shown in the cell header and the session list, falling back to the last prompt when no title exists yet.
- **Zoom the active grid cell in place on focus** (#310): the keyboard-focused terminal lifts and grows slightly, in place, so the active cell is obvious at a glance — via a CSS `transform: scale` that keeps text crisp and never changes the cell's layout box, so xterm is never refit and the PTY is never resized as focus moves between cells.
- **Zoom the new cell when adding a terminal while zoomed** (#313): pressing "+ Terminal" while a cell is expanded promotes the new cell into the enlarged view, so you configure and launch it where you're already looking instead of hunting for it in the filmstrip.
- **Animated expand/restore (FLIP)** (#298): zooming a grid cell animates from its grid slot to the enlarged view (and back) with a transform-only FLIP, so xterm refits once rather than every frame. Honors `prefers-reduced-motion`.
- **Live-reload `.mulmoterminal.json` — no filesystem watchers** (#303): editing a directory's `.mulmoterminal.json` recolors its terminals immediately, with no page reload, no server restart, and not a single fs watcher — the server already observes every write via Claude's `PostToolUse` hook, so the writer announces the change and nothing polls.
- **`mulmoterminal-config` skill (zod-backed)** (#297): a new `/mulmoterminal-config` skill authors a valid `.mulmoterminal.json` from a short conversation — for the current directory or a batch of recent directories — so nobody hand-writes the color/DSL config. The DSL is now defined once in zod (`z.infer` types + runtime validation + a shipped JSON Schema); the skill installs into the global Claude and Codex skill roots on boot and is launchable from a new toolbar button.

### Fixes

- **Canvas renderer stops CJK drift** (#315): long Japanese lines drifted past the terminal's right edge (English wrapped fine). xterm now uses the canvas renderer, drawing every glyph in its own fixed-grid cell, so per-glyph advance-width mismatch (common once JetBrains Mono is installed and the OS CJK fallback's width differs) can no longer accumulate.
- **Resume on-disk sessions even when a tmux session is alive** (#305): opening a past session could fail with `Session ID … is already in use` — claude's own error when `--session-id` is used for an id that already has an on-disk transcript. The server now always uses `--resume` for on-disk transcripts regardless of tmux liveness, so a tmux session that died between the check and the spawn (a reap, an `/exit`, or another instance on the shared tmux server) no longer aborts the launch.
- **Refocus the grid terminal after expand/collapse** (#312): expanding (⤢) or restoring (⤡) a cell teleports it in the DOM, which blurred the xterm textarea — you had to click before typing. The cell that should be active now grabs focus automatically via the lightweight `conn.focus` (no socket reconnect).
- **Pin expand/close to the top-right when header info overflows** (#300, #299): when the header's first row (name badge / git branch / model·context / tokens) grew, it pushed the ⤢ and ✕ buttons off-screen. The info now lives in an overflow-clipping track with the action buttons as a fixed sibling, so overflow clips the info chips (right-most first) while the buttons always stay put.

### Refactoring, chores & docs

- **Drop `trackStyle`'s dead zoom argument** (#301): a leftover parameter and `0fr`-collapse branch from a superseded pre-FLIP zoom approach — reachable only from its spec — were removed; behavior unchanged.
- **Dependency update** (#307): refreshed `package.json` / `yarn.lock`.
- **Grid-view user guide on GitHub Pages, JA/EN** (#295): a user-facing guide (`/docs`, just-the-docs) that leads with the product concept — a terminal-first environment where one engineer supervises many parallel AI agents — organized around the Supervise / See / Automate-&-investigate pillars, then teaches the grid view.

## mulmoterminal@0.8.0 — 2026-07-09

Feature release: **Codex as a first-class agent** in the single view, a **configurable terminal header** (custom action buttons + display chips driven by JSON), **per-directory cell colors**, and a layer of **agent-state visibility** (git chip, model/context badge, estimated cost, tool-call timeline, AI command summaries).

### Highlights

- **Codex is a first-class agent, at parity with Claude in the single view** — Codex now drives the GUI panel (charts / forms / collections / images) through its own tool calls, appears in the **sidebar** with a `codex` badge, and its past conversations are **listable and resumable** (from `~/.codex` rollout files; `codex resume <id>` over `/ws/codex`). The collection browser gains a persisted **“Launch with” [Claude | Codex]** toggle, and mulmoclaude skills work in Codex (workspace `.claude/skills/*` mirrored to `~/.codex/skills/*`; `/<slug> <msg>` rewritten to `Use the "<slug>" skill. <msg>`). (#240, #249, #257)
- **Configurable terminal header (buttons + chips via JSON)** — the running terminal’s header is user-configurable from the existing config files (project `<cwd>/.mulmoterminal.json` + global `~/.mulmoterminal/config.json`, merged); **with no config it’s identical to before.**
  - **Action buttons** (`buttons`): `run:"input"` types text into the live session (e.g. `/compact`); `run:"open"` opens `url` / `reveal` (Finder) / `files` (in-app explorer) / `view` (prs/wiki/collections/accounting); `run:"shell"` runs `cmd` in a command cell (server re-resolves by id, `${vars}` shell-escaped, `cmd` never sent to the browser). `${var}` = dir/branch/repo/ahead/behind/dirty/agent/model/task; `when` = `isGitRepo` / `agent == …` / `repo == …` with `&&`/`||`. (#285, #288)
  - **Display chips** (`chips`): reorder/hide the grid cell header built-ins (`git`/`diff`/`ctx`/`usage`) and add custom `{ label, text, when }` chips. `chips: null` (default) renders as before. (#290)

    ```json
    {
      "buttons": [
        { "id": "compact", "emoji": "🗜️", "label": "Compact", "run": "input", "text": "/compact", "when": "agent == claude" },
        { "id": "gh", "emoji": "🌐", "label": "Open on GitHub", "run": "open", "open": { "url": "https://github.com/${repo}" }, "when": "isGitRepo" },
        { "id": "build", "emoji": "🔨", "label": "Build", "run": "shell", "cmd": "yarn build" }
      ],
      "chips": ["ctx", "git", { "label": "env", "text": "⎇ ${branch}", "when": "isGitRepo" }]
    }
    ```
- **Per-directory cell colors** — `headerColor` / `headerTextColor` (#280) plus `cellColor` / `cellBorderColor` / `dotColor` / `buttonColor` (#283) in `.mulmoterminal.json` (all `#rrggbb`) so each project’s terminal is visually distinct; the working/blocked status tint still overrides the background while active.

    ```json
    { "headerColor": "#0b3d2e", "headerTextColor": "#e2f5ec", "cellColor": "#0e1117", "cellBorderColor": "#1f6f4f", "dotColor": "#22c55e", "buttonColor": "#a7f3d0" }
    ```
- **Know what your agents are doing** — a **git status chip** in every header (`⎇ branch ●dirty ↑ahead ↓behind`, #248); a **model / context badge** (`Opus · ctx 35%`, #255); **estimated cost ($)** Session/Today/This-month in Settings (#256); an **activity timeline** 🕘 of tool calls (#250); and **AI Summarize/Explain** ✦ of Run-cell output with **⧉ Copy as prompt** (#251, #268).

### Also

- Launcher preset chips are tinted when their dir already has a running session (#259); the two-row cell header was tidied (info on row 1, action icons on row 2) (#261, #270); clicking a filmstrip thumbnail’s header whitespace zooms/switches to it (#253).

### Fixes

- **Shift+Enter inserts a newline** (send `\x1b\r`; a later xterm `preventDefault` regression also fixed) (#264, #293); **macOS Option acts as Meta** for Claude’s Alt bindings (#266); **per-model context window** in the ctx% badge (1M for current-gen models, was showing 470%) (#276); **header prompt resets on `/clear`** (hooks tagged with a stable `x-mt-session` id since Claude reissues `session_id` on `/clear`/`/compact`) (#292); files view returns to its originating view (#272); grid zoom / filmstrip header polish (#275, #278).

### Docs

- README refreshed for the current app (Claude & Codex, worktrees/PRs, cost & tokens, Wiki/Collections/GUI panel, endpoint tables) plus tmux install instructions (#286).

📦 **npm**: [`mulmoterminal@0.8.0`](https://www.npmjs.com/package/mulmoterminal/v/0.8.0) — `npx mulmoterminal@latest`

## mulmoterminal@0.7.0 — 2026-07-08

Feature release: an opt-in **Docker sandbox** for the single-view Claude session, **Codex as a first-class agent** alongside Claude, user-configurable MCP servers, more remote-host (phone client) capabilities, and terminal clipboard/scroll fixes.

### Highlights
- **Docker sandbox for the single-view Claude session (opt-in)** (#205, #208, #211, #221, #222): run `claude` inside a container so it can't reach the host filesystem outside the bind-mounts, host processes, or arbitrary host ports (the project dir and `~/.claude` are bind-mounted read-write by design). macOS-only, opt-in via `MULMOTERMINAL_SANDBOX=1`. Authenticates from the macOS **Keychain** (the live credential is exported read-only into the container and **re-synced on every reconnect**), reaches the host GUI MCP over `host.docker.internal`, and **auto-builds its image on first run** from the shipped `Dockerfile.sandbox` (rebuilds when the Dockerfile changes). Opt-in host credentials — `gh`, `.gitconfig`, SSH agent — via a fixed allowlist (`SANDBOX_MOUNT_CONFIGS`), all mounted read-only.
- **Codex as a first-class agent** (#237, #238, #239): a new `AgentAdapter` seam lets MulmoTerminal drive agents other than Claude, with Codex as the first. First-class Codex sessions on `/ws/codex` (spawn, discover, resume by rollout id), a **Claude / Codex toggle** in the grid cell launch form, and the client protocol to connect them.
- **User MCP servers for the single-view session** (#207): configure your own MCP servers for the interactive Claude session.
- **More remote-host (phone client) capabilities** (#227, #228, #229): `listSkills`, `getFeed`, and offline-queued `startChat` (protocol v2).
- **Terminal clipboard & scroll fixes** (#206, #214, #215): OSC 52 copy now reaches the browser clipboard — including **through tmux** (Claude's auto-copy in grid terminals) — and the grid-terminal mouse wheel now scrolls the buffer instead of cycling shell history.

### Also
- **Collection action fixes**: pass collection paths to action seed prompts (#212); deliver auto-run prompts by typing rather than a tmux-overflowing CLI arg (#213).
- **Code quality**: function-size + complexity ESLint guards promoted from warning to error, with the offending functions refactored to satisfy them (#225, #230, #231, #232, #233, #234, #235).
- **Dependency bumps**: `@mulmoclaude/accounting-plugin@0.3.2`, `@mulmoclaude/core`.

📦 **npm**: [`mulmoterminal@0.7.0`](https://www.npmjs.com/package/mulmoterminal/v/0.7.0) — `npx mulmoterminal@latest`

## mulmoterminal@0.6.2 — 2026-07-04

Feature release: a cross-repo PRs & Issues view, selectable launch commands, a full-screen file explorer + Markdown editor, and tmux-backed session persistence.

### Highlights
- **PRs & Issues view** (#183, #187, #190): a full-screen **Pull requests & Issues** view (toolbar `call_merge` button) that aggregates open PRs **and** issues across multiple repositories via your server-side `gh` login. Configure `owner/repo` entries in Settings → Pull request repos. PRs show CI rollup / review decision / draft badges; each repo lists its latest 20 open issues with a link to the rest on GitHub. Rows are real links (right-click / ⌘-click / middle-click work). Per-repo errors never sink the view, and the two endpoints load independently.
- **Launch commands in the grid cell launcher** (#182): a grid cell can launch **any configured program besides Claude** — a plain shell, `codex`, any interactive command — set in Settings → Launch commands as `{ label, command }` (e.g. `Shell` → `$SHELL`). A launcher runs as a **persistent, reattachable terminal** in the cell's directory (survives page switches / reconnects); its dot shows running vs. exited.
- **Full-screen file explorer + Markdown editor** (#184): every terminal header has a 📁 **Files** button that opens a full-screen explorer rooted at that terminal's project dir. A lazy directory tree + a **CodeMirror 6** editor (Markdown / JS-TS / JSON), a Markdown **Preview** toggle (sandboxed), and Save (⌘/Ctrl-S). Reads and writes are contained within the project root — `..`/absolute/symlink escapes are rejected.
- **tmux-backed session persistence** (#197): if `tmux` is installed, Claude sessions and launchers run inside a tmux session, so **a server crash or restart no longer kills your terminals** — the processes keep running and reattach when the server comes back. It uses its own isolated tmux server (never your personal tmux). **No tmux → non-persistent fallback**, exactly as before.
- **Settings modal overflow fix** (#196): the Settings modal now scrolls internally when tall (the Launch commands section had pushed it past the viewport).

Also: dependency bump to `@mulmoclaude/core@^0.8.1` / `@mulmoclaude/collection-plugin@^0.7.0` / `tsx@^4.23.0` (#186), and internal plan-file tidy-ups.

📦 **npm**: [`mulmoterminal@0.6.2`](https://www.npmjs.com/package/mulmoterminal/v/0.6.2) — `npx mulmoterminal@latest`

## mulmoterminal@0.6.1 — 2026-07-03

Patch release: the three grid features merged since `mulmoterminal@0.6.0`.

### Highlights
- **Agent state split** (#174): grid cells now distinguish **blocked** (waiting on a permission/question), **done** (finished a turn, output unreviewed), **working**, and **idle** — each with its own color (blocked = amber glow, done = blue glow, working = pulsing blue), and the auto-order is refined to `blocked > done > idle > working`.
- **Per-cell token usage badge** (#175): each cell's header shows its session's cumulative tokens (⇡ input incl. cache · ⇣ output), k/M-formatted with a breakdown tooltip, refreshed when a turn finishes.
- **Grid status summary** (#178): the toolbar shows an at-a-glance tally across all pages — how many cells are blocked (need input) / done (review) / working — so you can tell something needs you even when it's on an off-screen page.

### What's Changed
* docs: add docs/ChangeLog.md (mirror of the 0.6.0 release notes) by @isamu in https://github.com/receptron/mulmoterminal/pull/172
* feat: エージェント状態を blocked / done / working / idle に細分化 (#174) by @isamu in https://github.com/receptron/mulmoterminal/pull/176
* feat: セル別トークン使用量バッジ (#175) by @isamu in https://github.com/receptron/mulmoterminal/pull/177
* feat: グリッド状態サマリーをツールバーに表示 (#178) by @isamu in https://github.com/receptron/mulmoterminal/pull/179
* chore: bump version to 0.6.1 by @isamu in https://github.com/receptron/mulmoterminal/pull/180

**Full Changelog**: https://github.com/receptron/mulmoterminal/compare/mulmoterminal@0.6.0...mulmoterminal@0.6.1

## mulmoterminal@0.6.0 — 2026-07-02

This release lands 41 commits since `mulmoterminal@0.5.0`, focused on navigation, session/terminal persistence, the launcher, content browsing (collections + wiki), runtime translation, and a set of safety guards.

### Highlights

#### Navigation & terminal persistence
- **vue-router for top-level navigation** (#161): the app's top-level views are now driven by vue-router instead of ad-hoc local state, giving real routes for the single view, grid, collections, wiki, and accounting.
- **Terminals survive navigation** (#158): switching between views no longer tears down the PTY WebSocket — a terminal you leave keeps running and reattaches when you come back, instead of reconnecting from scratch.
- **Dynamic favicon** (#154): the browser tab favicon reflects live session state (a terminal `>_` mark that switches between working / needs-attention / idle), reconciled against the authoritative session list so it stays correct after prune/reconnect.

#### Launcher & working directories
- **Recent working directories in the launcher** (#155): an empty cell launcher remembers the directories you've started terminals in, so you can re-pick them quickly.
- **Auto-recorded directory presets** (#164, #163): launched directories are captured automatically as presets in most-recently-used order, and legacy `localStorage` recents are migrated forward. The manual "Directory presets" editor in Settings was removed in favor of this.

#### Collections, wiki & custom views
- **Collection registry import** (#157): a Discover tab wires the collection plugin host bindings — importing from a registry, listing feeds, and delete bindings for collection / feed / view.
- **Read-only Wiki browser** (#165): browse a wiki inside MulmoTerminal.
- **Custom-view write tier** (#167): `PUT /view-data` lets custom views persist data.
- Bump `@mulmoclaude/accounting-plugin` to 0.3.1 (#168).

#### Runtime translation
- **Translation service via a hidden chat** (#145, #150): `POST /api/translation` performs on-demand translation through a hidden Claude chat, and draft chat for collection starters was fixed alongside it.

#### Safety & UX guards
- **Confirm before closing the tab** (#149): closing or reloading the tab while a terminal is live pops the browser's native confirm dialog, so MulmoTerminal isn't closed by accident. It stays silent when nothing is running.
- **No false prompt on dev reloads** (#166): Vite HMR full-reloads are exempted from the close guard, so saving during development doesn't trigger the dialog.
- **Don't reap active chat sessions on switch-away** (#152): working/waiting sessions are kept alive when you switch away from them.
- **Hide grid sessions from the chat sidebar** (#169): multi-terminal grid sessions no longer clutter the single-view chat sidebar.

#### Server & housekeeping
- Move the GUI MCP endpoint under the `/api` prefix (#160).
- Archive completed plans into `plans/done/` (#151), docs updates (#159), and dependency refreshes (#147, #162, #170).

📦 **npm**: [`mulmoterminal@0.6.0`](https://www.npmjs.com/package/mulmoterminal/v/0.6.0)

### What's Changed
* feat: runtime translation service via hidden chat (POST /api/translation) by @snakajima in https://github.com/receptron/mulmoterminal/pull/145
* feat: activate translation + fix draft chat for collection starters by @snakajima in https://github.com/receptron/mulmoterminal/pull/150
* chore: archive 36 completed plans into plans/done/ by @snakajima in https://github.com/receptron/mulmoterminal/pull/151
* fix: don't reap working/waiting chat sessions on switch-away by @snakajima in https://github.com/receptron/mulmoterminal/pull/152
* feat: タブを閉じる/リロード前に確認ダイアログ（ターミナルがあるときのみ） by @isamu in https://github.com/receptron/mulmoterminal/pull/149
* update by @isamu in https://github.com/receptron/mulmoterminal/pull/147
* feat: 動的 favicon（ターミナル >_ マーク・状態で切替） by @isamu in https://github.com/receptron/mulmoterminal/pull/154
* feat: remember recent working directories in the cell launcher by @snakajima in https://github.com/receptron/mulmoterminal/pull/155
* feat: persist terminal connections across UI navigation by @snakajima in https://github.com/receptron/mulmoterminal/pull/158
* docs: update product-profiles plan for MulmoBooks decisions by @snakajima in https://github.com/receptron/mulmoterminal/pull/159
* refactor(server): move GUI MCP endpoint under /api prefix by @snakajima in https://github.com/receptron/mulmoterminal/pull/160
* feat: adopt vue-router for top-level navigation by @snakajima in https://github.com/receptron/mulmoterminal/pull/161
* update by @isamu in https://github.com/receptron/mulmoterminal/pull/162
* feat: wire collection plugin host bindings — registry import + feeds list + delete by @isamu in https://github.com/receptron/mulmoterminal/pull/157
* feat(wiki): read-only Wiki browser on MulmoTerminal by @snakajima in https://github.com/receptron/mulmoterminal/pull/165
* feat(unload-guard): skip the close confirm for Vite HMR reloads by @snakajima in https://github.com/receptron/mulmoterminal/pull/166
* Wire the custom-view write tier (PUT /view-data) by @snakajima in https://github.com/receptron/mulmoterminal/pull/167
* feat: 起動 dir を自動 preset 化し Settings の Directory presets を撤去 (#163) by @isamu in https://github.com/receptron/mulmoterminal/pull/164
* chore: upgrade @mulmoclaude/accounting-plugin to 0.3.1 by @snakajima in https://github.com/receptron/mulmoterminal/pull/168
* fix: hide multi-terminal grid sessions from the chat sidebar by @snakajima in https://github.com/receptron/mulmoterminal/pull/169
* update by @isamu in https://github.com/receptron/mulmoterminal/pull/170
* chore: bump version to 0.6.0 by @isamu in https://github.com/receptron/mulmoterminal/pull/171

**Full Changelog**: https://github.com/receptron/mulmoterminal/compare/mulmoterminal@0.5.0...mulmoterminal@0.6.0
