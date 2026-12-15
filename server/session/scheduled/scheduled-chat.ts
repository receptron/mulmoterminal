// What a user's scheduled task's chat IS, as opposed to how it is spawned.
//
// Split from index.ts for the reason background-chat.ts was split from its route: the rules below
// are policy, and the caller is otherwise a uuid, a spawn and a try/catch. Policy nothing can
// assert is policy that drifts — and this one is two halves that have to agree.
//
// A scheduled chat is a BACKGROUND WORKER, the same as `spawnBackgroundChat hidden:true`, because
// it is dispatched by a clock rather than by someone at a keyboard. It was already half of one:
// `scheduledSessions.register` puts it on the background retention, whose stated reason is that
// "nobody is waiting for it to finish and nothing else would ever end it". The chat list still
// showed it as a session the user had started. These two now agree.
//
// Two consequences follow, and both are the point rather than side effects:
//   - it takes NO grid cell. A visible spawn is marked unplaced so the next grid adopts it, and
//     for a task firing hourly that is a cell per firing, forever — reaching MAX_TERMINALS with
//     nobody having asked for a single terminal.
//   - a FAILED one still says so. Quiet is right while it works and wrong when it dies: nothing
//     pulls the user's attention, so without the hook a failed task is never learned.
//
// And one thing it does NOT inherit: Web Push still fires for it. See markUserScheduledSessionDurably —
// "quiet" here means out of the chat list and off the grid, not unreachable.
import { backgroundMarkers, markFailedWorker, markUserScheduledSessionDurably } from "../registry.js";
import { runWithHiddenMarker } from "../transcript/hiddenMarker.js";
import { registerCompletionHook, type OwnsTurn, type TurnEndSource } from "../activity/completion-hooks.js";

export interface ScheduledChatDeps {
  /** Start the PTY. Separate so the policy can be exercised without spawning anything. */
  spawn: (sessionId: string) => void;
  /** Put it on the scheduled-session retention — nothing else would ever end it. */
  retain: (sessionId: string) => void;
  /** Told the outcome once the turn finishes (or its teardown reports failure), for the
   *  scheduler to record the run. Threaded through here rather than registered by the caller
   *  because the hook map holds exactly ONE hook per session: a second registration would
   *  replace the failed-worker mark below instead of running alongside it. */
  onComplete?: ((outcome: { didError: boolean }, sessionId: string) => void | Promise<void>) | undefined;
  /** The one source whose turn end is this run's outcome: a Stop posted for the id by another agent
   *  sharing its environment must not be taken for it. Teardown is always heard. */
  turnEndSource: TurnEndSource;
  /** Whether a turn end from that source is this run's own (antigravity: the turn answered the run's
   *  seed, so a turn sent an exact copy of it is not told apart). Absent: every end from the source is. */
  ownsTurn?: OwnsTurn | undefined;
}

/**
 * Run a scheduled task's chat as a background worker.
 *
 * The completion hook is registered AFTER the spawn: a launch that threw has no session to report
 * on, and registering first would leave a hook nothing will ever fire or clear.
 *
 * Only for an agent whose turn end reaches this hook — claude's Stop, codex's rollout, antigravity's
 * Stop through a hooks file checked before the spawn (scheduled-antigravity.ts) — because a
 * recorder on an agent that cannot report success would mark every successful run as failed. A codex
 * run hears its end only through the rollout tail, and is attributed only the rollout that starts with
 * the seed it typed, which carries its session id (scheduled-run-seed.ts) — not another chat's, unless that
 * chat began with a copy of the seed. The tail
 * lives with the PTY entry, so a run whose session is torn down before the tail reads the end, or that
 * never typed its seed, is filed as failed. When its tmux client alone dies, its recorder stops taking
 * turn ends (retireRolloutHook), so a turn typed after a reconnect is not taken for it, and the run is
 * filed as failed once its session is confirmed gone (scheduled-run-ends.ts).
 */
export function spawnScheduledWorker(sessionId: string, deps: ScheduledChatDeps): void {
  // Background in every respect EXCEPT the phone. A background session's finished turn never
  // pushes, on the reasoning that it "isn't a real user task" — and a task the user configured to
  // run while they are away is exactly that, with the phone the only way they would hear about it
  // (Codex, PR #1196). On disk before the spawn: a server that reattaches the session must find the
  // mark, or it would look for a codex run's rollout by timing. A mark left by a spawn that threw
  // names a session that never existed.
  markUserScheduledSessionDurably(sessionId);
  runWithHiddenMarker(true, sessionId, backgroundMarkers, () => deps.spawn(sessionId));
  deps.retain(sessionId);
  registerCompletionHook(
    sessionId,
    async (outcome) => {
      if (outcome.didError) markFailedWorker(sessionId);
      await deps.onComplete?.(outcome, sessionId);
    },
    deps.turnEndSource,
    deps.ownsTurn,
    { endsWithProcess: true },
  );
}
