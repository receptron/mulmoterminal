# feat: run a scheduled skill with `agent: antigravity` (#4026)

## Problem

A scheduled skill records its outcome when the spawned agent's turn ends, through `runCompletionHook`.
antigravity (agy) reports its turn end through the `Stop` hook this server merges into
`<cwd>/.agents/hooks.json` (`antigravity-hooks-file.ts`), and `/api/hook` already turns that into a
`stop-hook` completion (`hook-routes.ts`). But the file belongs to the directory: it may be read-only,
a symlink we refuse to write through, or hold an entry agy rejects, and one rejected entry makes agy
drop the whole file. So `canRunAgent` accepts only `claude` and `codex`.

## Decision (user, 2026-12-15)

Hook-file precondition, not an independent turn-end signal. Before a scheduled antigravity run starts,
confirm the hooks file agy will read carries our entry in the measured shape. If it does not, refuse
the run with the reason; it is filed as a failed run, as any run that cannot be started is.

## Design

- `SCHEDULED_CHAT_AGENTS` gains `antigravity`. Its first prompt is the codex one (read the SKILL.md by
  path), so it does not depend on agy expanding `/<slug>`.
- A pure check, `antigravityHooksReadiness(parsed, platform)` in
  `server/agents/antigravity/antigravity-hooks-ready.ts`, answers ready or a reason:
  - Windows: the hook command is an `sh` line and is never written there.
  - The file is not a JSON object (`readAntigravityConfig` returns null).
  - Our `mulmoterminal` entry is missing or differs from `ourAntigravityHook()`.
  - Any entry's matcherless event (`PreInvocation`, `Stop`) holds a handler without a string
    `command`: the one rejection measured in #3034 (`command hook must specify 'command'`).
- The scheduled spawn for antigravity is prepared before the worker starts (the only async step):
  read the directory's registered GUI MCP groups (`registeredGuiMcpGroups`, a failure fails the run
  rather than clearing the shared file), sync the hooks file, read it back and check it. Then the
  worker spawns synchronously, as for claude and codex, so the completion hook is still registered in
  the same tick as the spawn.
- `ScheduledChatSpawn` may therefore return a promise; `fireScheduledChat` and `spawnSystemChat`
  await it, so a refused preparation is recorded exactly as a thrown spawn is today.

## Known limits

- agy's full hooks schema is not known. An entry agy rejects for another reason passes the check; the
  run then never hears its Stop and is filed as failed when the scheduled session is torn down. Errs
  towards failure, never a false success.
- The file can change between the check and agy reading it (another tool rewriting it). Same outcome.

## Verification

- Specs for the pure check (every reason and the ready case), the agent list and message, and the
  prepared spawn (refusal is a failed run; groups are passed; Windows refuses).
- `yarn format`, `yarn lint`, `yarn typecheck`, `yarn build`, the scheduler and scheduled-session specs.
