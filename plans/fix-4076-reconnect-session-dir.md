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

## Decisions (from the issue)

- Scope: these four agents. The launcher (`handleLaunchConnection`) and claude are not touched.
- No tmux `pane_current_path` fallback: with nothing remembered, the request's directory is kept,
  as copilot and cursor do.

## Tests

- codex: a restart reconnect with a remembered directory spawns there (the existing test pinned
  the request's directory for the spawn; it now pins the remembered one).
- muse: groups, the resume probe and the spawn all take the remembered directory.
- agy: a reconnect with a remembered directory spawns there.
