# fix #4076: run a reconnected agy / grok / muse / codex session in its own directory

## Problem

The single view leaves `cwd` unset on purpose, so its socket carries no `?cwd=`, and the server
resolves that to the default workspace. After a server restart there is no live pty, so for these
four agents the worktree reservation, the admission (which records the cell's directory and
announces it to the browser) and the spawn all used the request's directory:

- a tmux survivor was recorded as running in the default workspace;
- with tmux gone too, the cold resume started the agent in the default workspace;
- muse's and grok's resume probes looked in the wrong directory and could decline to resume.

The remembered session directory (`sessionCwd`) was already read, but only for the tool groups.
copilot and cursor fixed the same thing in #2063 with `admitInSessionDir`.

## Change

- `handleDirectoryMcpAgentConnection` (agy, grok, muse) and `handleCodexConnection` admit through
  `admitInSessionDir`, and use its `sessionDir` for the groups and the spawn.
- The directory-MCP resolver is handed the remembered directory when there is one, as copilot's
  is, so muse's and grok's probes ask the right directory. agy's resolver ignores the argument.
- `devTerminalCwdsHydrated` is awaited before resolving, not just before the groups.
- The remembered directory counts only while it is still an absolute directory that exists
  (`rememberedSessionDir`, through `existingWorkspace`). A removed one (a deleted worktree) falls
  back to the request's directory, as before this change: handed to agy's spawn, its config
  writers would create the directory again before the spawn's own check could refuse it. This also
  applies to copilot and cursor, which share `admitInSessionDir` and had the same hole.
- The remembered-directory log keeps a path exactly as written. It used to trim it, so a
  directory whose name ends in whitespace was remembered as a different one, which now decides
  where a reconnect starts. Lines with ordinary paths parse the same: old and new parsers agreed
  on generated logs without such names.

## Decisions (from the issue)

- Scope: these four agents. The launcher (`handleLaunchConnection`) and claude are not touched.
- No tmux `pane_current_path` fallback: with nothing remembered, the request's directory is kept,
  as copilot and cursor do.

## Known limits

- tmux can die between the worktree-reservation probe and the spawn, so a survivor that skipped
  reservation can still take the fresh-spawn path. This predates the change and is shared with
  copilot and cursor.

## Tests

- codex: a restart reconnect with a remembered directory spawns there (the existing test pinned
  the request's directory for the spawn; it now pins the remembered one).
- muse: groups, the resume probe and the spawn all take the remembered directory.
- agy: a reconnect with a remembered directory spawns there; a grid reconnect records and announces it.
- muse: the probe waits for the remembered-directory log; a declined key's replacement id starts in
  the request's directory.
- codex: admission and spawn wait for the remembered-directory log; a grid reconnect records it.
- registry: a removed directory is withdrawn, and stays removed.
- Mutations run, each red: unchecked remembered directory; either handler without the hydration
  await; either handler not marking a grid cell; the probe, or either spawn, given the request's
  directory.
