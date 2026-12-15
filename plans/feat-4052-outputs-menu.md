# Outputs menu (#4052)

A project names where its results land; the cell header lists the newest of them and opens the
picked one in the right pane.

## Config

`.mulmoterminal.json` → `outputs: string[]`, directories relative to the file or absolute. Resolved
on load like `addDirs` (`resolveOutputDirs`): trimmed, made absolute against the file's directory,
kept only when it is a directory now, de-duplicated, capped. Unlike `addDirs` the directory itself
is allowed (`"."` lists the project's top level).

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
- Re-read on cwd change, when the menu opens, and when the cell's turn ends (`turnEnded`, from the
  status `TerminalCell` already computes, passed as a prop).
- A dot on the button when the newest file is newer than the newest one seen when the menu was last
  opened (`hasUnseenOutput`, pure). The first read marks everything as seen.
- Rows: name, folder, age (`relativeTime`); filtered by `isPaneViewable`.
- Pick: `tryOpenInPane` with the cell's session; when the pane cannot take it, the terminal click's
  fallback — the full-screen view for a file under the cell, a one-file tab for one outside.

Settings: `outputs` joins the directory form's string lists (like `decks`).

## Not here

- Re-drawing an open preview when its file is rewritten (follow-up).
- Remote cells.
- Subdirectories.
