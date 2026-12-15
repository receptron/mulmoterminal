# Outputs menu (#4052)

A project names where its results land; the cell header lists the newest of them and opens the
picked one in the right pane.

## Config

`.mulmoterminal.json` → `outputs: string[]`, directories relative to the file or absolute. Resolved
on load like `addDirs` (`resolveOutputDirs`): trimmed, made absolute against the file's directory,
de-duplicated, capped to the first 16 entries. Unlike `addDirs` the directory itself is allowed
(`"."` lists the project's top level), and nothing is checked on disk: a folder the first render has
not created yet is still declared, so a shell keeps its button, and the listing reads it as empty.

Not inherited into a managed worktree's generated config, for `addDirs`' reason: the parsed value
is absolute, so copying it would point the worktree at the parent's folders. A repository that
commits its `.mulmoterminal.json` gets the relative entries resolved inside each tree anyway.

## Server

`GET /api/outputs?cwd=` beside `/api/mulmo/decks` in `mountDirListings`: `{ cwd, declared, files }`,
`files` = `{ path, mtimeMs }[]`, absolute, newest first.

- `common/outputFiles.ts` (pure): which entries count (a regular file, not hidden) and the newest-first
  order with a cap — the ordering ties broken by path so two machines answer the same.
- `server/backends/outputs/outputList.ts`: reads each directory with `opendir`, stopping after a
  per-directory entry budget (a render folder can hold thousands of frames), stats what it read,
  and hands the rest to the pure part. Disk access injected.
- The route is decided NEVER_FORWARDED for remote hosts: the menu is drawn for local cells only.

## Client

`OutputsMenu.vue` beside `MulmoMenu` in `Terminal.vue`'s header, on local cells: agent cells (`runMenu`)
and shell cells (`outputsMenu`, set by `LauncherCell`), since a shell's render script writes to the same
folders. A shell reports no turn end, so there it is re-read on a cwd change and when the menu opens.

- Shown when the directory declares outputs; an empty list says so inside the menu.
- Re-read on cwd change, when the menu opens, when the cell's turn ends (`turnEnded` over
  `replyStatus`, so background work after the reply does not hold it back), and when this
  directory's config is rewritten (the `dir-config` channel: a shell has no turn end).
- A dot on the button when a file newer than any seen has appeared (`hasUnseenOutput`, pure). Seen means
  shown in the open menu, including rows a re-read adds while it is open; closing marks nothing. The
  first successful answer for a cwd is the baseline. The mark lives in `Terminal.vue` (a `seen` model),
  because the header is unmounted while another cell is enlarged.
- A failed or unreadable re-read keeps the last list for the same cwd, so a shell's button stays to retry.
- The open menu is placed again, and focus moved into it, when its rows change (`refit` on the shared
  anchored menu). A focused item is scrolled into the panel's view, for keys and for refit alike.
- The trigger's accessible name says when something is new; the dot itself is decorative.
- Rows: name, folder, age (`relativeTime`). No pane-kind filter: almost every kind is pane-viewable,
  and filtering after the server's cap could hide everything behind a run of the few that are not.
- The server leaves out a path the pane would name differently (`paneNameable.ts`, the reply strip's checks).
- Pick: `tryOpenInPane` with the cell's session; when the pane cannot take it, the terminal click's
  fallback, per kind as a click decides it.

Settings: `outputs` joins the directory form's string lists (like `decks`).

## Not here

- Re-drawing an open preview when its file is rewritten (follow-up).
- Remote cells.
- Subdirectories.
