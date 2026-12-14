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
- **Which rollout is the run's.** A fresh codex rollout is otherwise attributed by timing: the only new
  one in the directory (`soleFresh` in `codex-session.ts`). That can hand a scheduled run another chat's
  rollout, and with it that chat's transcript, resume and pushes, and a recorded success for a run that
  never happened. Review rounds 1-3 (Codex, 2026-12-14) found that one check after another — on the
  turn end, on later ends, on the push — each left a path that ran before it. Round 4 inverted the rule
  instead: a scheduled codex run is attributed ONLY the rollout whose first prompt is the seed it typed
  (`codex-run-seed.ts`, `pickSeededSession`), and the seed ends with the session's own id. A rollout that
  does not start with it is never claimed or recorded, so nothing downstream needs to check. Two codex
  chats starting together in one directory, the limit this plan first accepted, are told apart when
  both are scheduled runs; see the limits below for an ordinary cell racing one.
- **Known limits (decided with the user).** Each errs towards failure or no record, never towards a
  false success: a run that never types its seed, or whose session is torn down within a poll of its
  end, is filed as failed (F4); a run whose tmux client alone died stops being tailed and is not filed
  (F5) — its recorder is retired with the client (`retireRolloutHook`), so a turn typed after a
  reconnect is never taken for it. The scheduled mark is written to disk synchronously BEFORE the
  session's tmux exists (a write that fails fails the run), and a reattach with no mapping re-reads that
  log and recovers nothing for a scheduled run, or when the log cannot be read, since the seed is not
  kept past the first spawn. So any server that can see the session can see the mark. A cold respawn under the id (tmux gone) is a new conversation the
  run's recorder no longer hears — the teardown already filed it. The recorder takes an outcome only
  from its own agent (`turnEndSource`): a Stop posted for the id by another agent is not a codex run's
  end. Not prevented: an ordinary codex cell starting in the same folder at the same moment, which still
  picks by timing, can claim the run's rollout first; the run then sees no end and is filed as failed.
  Two rollouts whose first prompt is the same seed (a copied conversation) are not told apart.

- **Never asks for approval.** A hidden run has no one to answer codex's approval dialog, so the
  scheduled spawn passes `neverAsk` (`approval_policy="never"`), as issue and review sessions do: what
  the sandbox refuses fails the command instead of stalling the run until retention reaps it. The
  sandbox, network and writable roots are unchanged.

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
   sends per agent: `/<slug>` for claude, a prompt naming the slug and the file for codex. A path the
   typing sanitizer would change is refused, and the refusal is recorded as that window's run.
5. `server/agents/codex/codex-run-seed.ts` (new) and `codex-session.ts`: the seed, reading a rollout's
   first prompt, and `pickSeededSession`. `spawn-codex.ts` takes `attributeBySeed`, which only the
   scheduled spawn sets; every other session keeps the timing rule.
6. `server/backends/scheduler/skill-schedules.ts`: `canRunAgent` accepts `codex`; dispatch passes the
   agent and the message, from the sources the registered tasks were planned from.
7. `server/backends/scheduler/scheduled-run.ts`, `server/session/scheduled/scheduled-sessions-boot.ts`,
   `server/index.ts`: the scheduled spawn takes an agent and starts codex with `spawnCodexPty`,
   carrying the whole GUI MCP as a seeded background chat does.
8. Docs: `docs/guide/{en,ja}/features.md` (Scheduled skills row).

## Out of scope

- `agent: antigravity` (#4026).
- Hidden codex background chats (`spawnBackgroundChat`) still register no failure signal.
- The F4 / F5 limits above.
- A Stop posted under a codex session's id by another agent it hosts (an antigravity child) still moves
  that session's activity dot and can request a "finished" push, as on main for every codex session.
  The scheduled recorder ignores it (source-bound); the route itself is unchanged here.
