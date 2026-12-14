# feat: run a scheduled skill with `agent: codex` (#4025)

## Problem

A skill whose `SKILL.md` has `schedule:` runs on its own (#4015). The run's outcome is recorded when
the spawned agent's turn ends, through `runCompletionHook`. Claude reaches it from its `Stop` hook. A
codex session's turn end is read from its rollout (`applyBoundary` in
`server/session/activity/codex-activity-track.ts`), which never calls the hook. So `canRunAgent`
accepts `claude` only, and a skill naming `codex` is logged as not runnable.

## Decisions (user, 2026-12-14)

- **Outcome.** codex writes `task_complete` both for a turn that finished normally and for one that
  ended in an error, with no error field, so the two cannot be told apart. An interrupted turn
  writes `turn_aborted` instead. Record `task_complete` as success and `turn_aborted` as failure.
- **Two codex sessions starting together in one directory.** The rollout is attributed to a session
  only when exactly one new rollout matches the directory (`soleFresh` in `codex-session.ts`), so two
  codex sessions started there at about the same time are both left untracked. Their turn end never
  arrives, and each run is recorded as failed only when its session is reaped. Accepted as a known
  limit, written down here, in the code and on the issue; not fixed in this change.

## Found while reading

codex does not read `.claude/skills`. It sees its own skills root, which mirrors the workspace's
`.claude/skills` only when the workspace is the managed one (`refreshCodexSkillsMirror`). A user skill
(`~/.claude/skills`) or a project skill is invisible to it, so the `Use the "<slug>" skill.` seed that
seeded background chats use would ask for a skill codex cannot find. The scheduled codex prompt
therefore names the skill's `SKILL.md` path, which the scan already knows.

## Changes

1. `server/agents/codex/codex-activity.ts`: a third boundary, `aborted`, for `turn_aborted`. It maps to
   the same `Stop` event as `completed`, so the working flag, the attention flag and the push are
   unchanged.
2. `server/session/activity/codex-activity-track.ts`: `applyBoundary` fires `runCompletionHook` on
   `completed` (success) and `aborted` (failure). A no-op unless a hook was registered.
3. `server/backends/scheduler/skill-schedule-sources.ts`, `skill-scan.ts`: a found skill carries its
   `SKILL.md` path; the sources carry it to dispatch.
4. `server/backends/scheduler/skill-run-message.ts` (new, pure): the message a scheduled skill run
   sends per agent: `/<slug>` for claude, a prompt naming the slug and the file for codex.
5. `server/backends/scheduler/skill-schedules.ts`: `canRunAgent` accepts `codex`; dispatch passes the
   agent and the message.
6. `server/backends/scheduler/scheduled-run.ts`, `server/session/scheduled/scheduled-sessions-boot.ts`,
   `server/index.ts`: the scheduled spawn takes an agent and starts codex with `spawnCodexPty`,
   carrying the whole GUI MCP as a seeded background chat does.
7. Docs: `docs/guide/{en,ja}/features.md` (Scheduled skills row).

## Out of scope

- `agent: antigravity` (#4026).
- Hidden codex background chats (`spawnBackgroundChat`) still register no failure signal.
- The simultaneous-start limit above.
