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
  - Any entry's matcherless event (`SessionStart`, `PreInvocation`, `PostInvocation`, `Stop`, all four
    measured in #3034) holds a handler without a string `command` (`command hook must specify
    'command'`).
- Before the file is synced or read, a `hooks.json` that is not a regular file (a link, a FIFO, a
  directory) refuses the run: a FIFO would block the server's read.
- The run's recorder takes its outcome only from a Stop posted with `x-mt-agent: antigravity`
  (`antigravity-hook` source), so another agent posting under the inherited session id cannot end it,
  and only when the turn that Stop ends answered the run's seed exactly: the message plus
  `(scheduled run <session id>)`, as codex's, compared with the Stop payload's `lastUserInput`.
  Measured on agy: the first `--prompt-interactive` turn in a trusted folder posts `PreInvocation` and
  `Stop`, and both carry `lastUserInput` equal to the seed verbatim. So a nested agy's turn, or a later
  turn typed into the run's own conversation, is not taken (unless sent an exact copy of the seed,
  which carries the run's id; codex has the same limit), and nothing is read from disk to decide.
  A seed longer than `SEED_ARGV_MAX_BYTES` would travel as a file reference and is refused instead.
- Before anything is written, the run is refused when the directory no longer exists (the hooks write
  would recreate a deleted project), when agy does not list it in `trustedWorkspaces` (agy asks
  whether to trust it, even with `--dangerously-skip-permissions`, and nobody would answer; measured:
  a subfolder of a trusted folder is asked again), or when the groups lookup does not settle within
  `GROUPS_LOOKUP_TIMEOUT_MS` (the scheduler skips its ticks while a dispatch is pending). The lookup's
  config reads and the trust read open nonblocking and accept only a regular file
  (`server/files/read-regular-file.ts`), so a FIFO reads as nothing rather than holding a worker.
  Order: trust, then the groups, then the directory check. The check, the hooks write and the
  readback run synchronously after the last await, so a directory removed during either read is not
  recreated; the worker then spawns in a promise continuation, with no I/O awaited in between.
  An untrusted folder is refused rather than added to agy's trusted list for the user (decided with
  the user, review round 5).
- The permission model is unchanged: agy is started with `--dangerously-skip-permissions`, as every
  agy session here is (decided with the user, round 1). The guide says so.
- The scheduled spawn for antigravity is prepared before the worker starts (the only async step):
  read the directory's registered GUI MCP groups (`registeredGuiMcpGroups`, as every agy spawn does;
  a rejection refuses the run), sync the hooks file, read it back and check it. Then the
  worker spawns synchronously, as for claude and codex, so the completion hook is still registered in
  the same tick as the spawn.
- `ScheduledChatSpawn` may therefore return a promise; `fireScheduledChat` and `spawnSystemChat`
  await it, so a refused preparation is recorded exactly as a thrown spawn is today.

## Known limits

- `registeredGuiMcpGroups` reads an unreadable or malformed Claude config as missing, so a run can
  start with fewer groups and rewrite the directory's managed MCP entries, as an interactive or
  background agy spawn already does. Shared with those paths; not fixed here (#4048).
- A run whose tmux client dies before the scheduled session is evicted is not recorded (the same as a
  claude run, #4050), and the recorder is process-local, so a restart loses it.
- A fresh agy session's conversation is still attributed by timing (#4049); the outcome does not
  depend on it.
- agy's full hooks schema is not known. An entry agy rejects for another reason passes the check; the
  run then never hears its Stop and is filed as failed when the scheduled session is torn down, if
  that teardown is heard (see #4050).
- The file can change between the check and agy reading it (another tool rewriting it). Same outcome.
- `excludeFromGit` follows a link at `.git/info/exclude`, as it does for every agy, cursor and grok
  spawn (#4051).

## Verification

- Specs for the pure check (every reason and the ready case), the agent list and message, and the
  prepared spawn (refusal is a failed run; groups are passed; Windows refuses).
- `yarn format`, `yarn lint`, `yarn typecheck`, `yarn build`, the scheduler and scheduled-session specs.
