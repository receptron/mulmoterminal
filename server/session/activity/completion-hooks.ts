// One-shot completion hooks for background worker sessions: a callback fired when a hidden
// worker finishes, so whoever dispatched it learns the outcome without polling. The feeds
// engine registers one per scheduled agent-ingest refresh to count consecutive failures and
// raise/clear its failure bell.
//
// Ported from MulmoClaude's `server/agent/backgroundSessions.ts`, which owns the same seam
// for the same engine — SAME function names and the same one-shot contract, so the two hosts
// answer the feeds engine identically.
//
// DELIBERATE DIVERGENCE, and it is the whole difficulty: MulmoClaude runs the agent IN
// PROCESS, so its `didError` falls out of a try/catch around the run. MulmoTerminal runs
// `claude` as a PTY child, and there is nothing to wrap. Its callers derive the outcome from
// which lifecycle events a session reached instead — see the Stop / reap call sites.
//
// Best-effort by design: a server restart mid-run drops the map, but the next scheduled tick
// re-dispatches the refresh anyway, so nothing is permanently lost.
import { SESSION_ID_RE } from "../../config/env.js";

export type CompletionHook = (outcome: { didError: boolean }) => void | Promise<void>;

/** Who reports a session's outcome: claude's Stop through /api/hook, antigravity's Stop through the
 *  same route, a codex turn end read from its rollout, or the session's teardown (always a failure,
 *  and always accepted). */
export type CompletionSource = "stop-hook" | "antigravity-hook" | "codex-rollout" | "teardown";

/** A source that can report success: everything but the teardown. */
export type TurnEndSource = Exclude<CompletionSource, "teardown">;

interface RegisteredHook {
  hook: CompletionHook;
  /** The one source besides teardown this hook takes an outcome from; null once retired, when only
   *  the teardown is taken. */
  reportsFrom: TurnEndSource | null;
  /** Whether a turn end is this run's, from the prompt that turn answered. Absent: every end from
   *  `reportsFrom` is. */
  ownsTurn?: OwnsTurn | undefined;
  /** Filed as failed when a new process starts under the id: the run's own process is then gone, and
   *  the newcomer (a resumed conversation) would otherwise report its first turn as the run's. */
  endsWithProcess?: boolean | undefined;
}

/** Asked of a turn end before it is taken: an agent the run started, in the same environment, posts
 *  its own ends under the run's id, and so does a later turn of the run's own conversation. */
export type OwnsTurn = (turnPrompt: string | undefined) => boolean;

const completionHooks = new Map<string, RegisteredHook>();

/** Register a one-shot hook for a background worker session. Last writer wins. `reportsFrom` binds it
 *  to one agent's outcome: /api/hook accepts a Stop for any id, so a codex run's recorder would
 *  otherwise take one from another agent started under the same id's environment. */
export function registerCompletionHook(
  sessionId: string,
  hook: CompletionHook,
  reportsFrom: TurnEndSource,
  ownsTurn?: OwnsTurn,
  options: { endsWithProcess?: boolean } = {},
): void {
  if (!SESSION_ID_RE.test(sessionId)) return;
  completionHooks.set(sessionId, { hook, reportsFrom, ownsTurn, endsWithProcess: options.endsWithProcess });
}

/** A new process has started under the id (not a reattach to the one still running). A hook that ends
 *  with its process is filed as failed, and dropped BEFORE the first await, so the newcomer's first
 *  turn end can never reach it. */
export async function settleOnNewProcess(sessionId: string): Promise<void> {
  const registered = completionHooks.get(sessionId);
  if (!registered?.endsWithProcess) return;
  completionHooks.delete(sessionId);
  await registered.hook({ didError: true });
}

/** The source a Stop posted to /api/hook reports from, by the agent its `x-mt-agent` header names: an
 *  antigravity run's recorder takes only antigravity's, so a Stop another agent posts under the
 *  run's inherited session id is not taken for its end. */
export const hookTurnEndSource = (agent: string): TurnEndSource => (agent === "antigravity" ? "antigravity-hook" : "stop-hook");

/** A hook for a claude session, whose turn ends only through its Stop hook. */
export function registerClaudeCompletionHook(sessionId: string, hook: CompletionHook): void {
  registerCompletionHook(sessionId, hook, "stop-hook");
}

/** Stop a hook fed by a codex rollout from taking turn ends once that rollout's tail is gone (the
 *  client died while the session lives on): nothing can report its turn honestly any more, and a later
 *  turn, typed after a reconnect, must not be taken for the scheduled one. It still takes the
 *  session's teardown, so the run is filed as failed when its session goes. */
export function retireRolloutHook(sessionId: string): void {
  const registered = completionHooks.get(sessionId);
  if (registered?.reportsFrom === "codex-rollout") registered.reportsFrom = null;
}

/** What the session's registered completion hook says about a turn being its own, or undefined when
 *  none is registered. A scheduled run's turn is the one its seed started; an agy started from
 *  inside the run posts under its id too. */
export function registeredTurnOwnership(sessionId: string, turnPrompt: string | undefined): boolean | undefined {
  const registered = completionHooks.get(sessionId);
  if (!registered) return undefined;
  return registered.ownsTurn ? registered.ownsTurn(turnPrompt) : true;
}

/** Drop a hook whose dispatch never produced a run, so nothing will ever fire it. */
export function unregisterCompletionHook(sessionId: string): void {
  completionHooks.delete(sessionId);
}

/** Fire a session's hook, if one is registered, then drop it so it cannot fire twice.
 *
 *  ONE-SHOT is load-bearing, not a nicety. The success and failure call sites both fire
 *  unconditionally — a finished turn reports success, and the later teardown of that same
 *  session reports failure — and it is this function dropping the hook that makes the FIRST
 *  answer the real one. Reversing that would report every successful refresh as failed the
 *  moment it was cleaned up.
 *
 *  The lookup and the call live together on purpose: the invoked value is then always a
 *  closure WE stored under a server-generated id, never one a caller selected by a
 *  request-derived key. A throwing hook rejects, for the caller to catch and log. */
export async function runCompletionHook(
  sessionId: string,
  outcome: { didError: boolean },
  source: CompletionSource,
  turnPrompt?: string | undefined,
): Promise<void> {
  if (!SESSION_ID_RE.test(sessionId)) return;
  const registered = completionHooks.get(sessionId);
  if (!registered) return;
  if (source !== "teardown" && registered.reportsFrom !== source) return;
  if (source !== "teardown" && registered.ownsTurn && !registered.ownsTurn(turnPrompt)) return;
  completionHooks.delete(sessionId);
  await registered.hook(outcome);
}
