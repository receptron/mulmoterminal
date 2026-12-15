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
  /** The one source besides teardown this hook takes an outcome from. */
  reportsFrom: TurnEndSource;
  /** The agent's own id for the conversation whose turn this is, once its start was heard. A Stop
   *  naming another (an agent the run started, in the same environment) is not this turn's end. */
  origin?: string;
}

const completionHooks = new Map<string, RegisteredHook>();

/** Register a one-shot hook for a background worker session. Last writer wins. `reportsFrom` binds it
 *  to one agent's outcome: /api/hook accepts a Stop for any id, so a codex run's recorder would
 *  otherwise take one from another agent started under the same id's environment. */
export function registerCompletionHook(sessionId: string, hook: CompletionHook, reportsFrom: TurnEndSource): void {
  if (!SESSION_ID_RE.test(sessionId)) return;
  completionHooks.set(sessionId, { hook, reportsFrom });
}

/** The source a Stop posted to /api/hook reports from, by the agent its `x-mt-agent` header names: an
 *  antigravity run's recorder takes only antigravity's, so a Stop another agent posts under the
 *  run's inherited session id is not taken for its end. */
export const hookTurnEndSource = (agent: string): TurnEndSource => (agent === "antigravity" ? "antigravity-hook" : "stop-hook");

/** A hook for a claude session, whose turn ends only through its Stop hook. */
export function registerClaudeCompletionHook(sessionId: string, hook: CompletionHook): void {
  registerCompletionHook(sessionId, hook, "stop-hook");
}

/** Bind a hook to the conversation whose turn just STARTED, the first one heard for it from `source`.
 *  A no-op for any other source, or once bound: a later conversation is one the run started. */
export function claimTurnOrigin(sessionId: string, source: TurnEndSource, origin: string): void {
  const registered = completionHooks.get(sessionId);
  if (registered?.reportsFrom === source && registered.origin === undefined) registered.origin = origin;
}

/** Drop a hook fed by a codex rollout once that rollout's tail is gone (the client died while the
 *  session lives on): nothing can report its turn honestly any more, and a later turn, typed after a
 *  reconnect, must not be taken for the scheduled one. */
export function retireRolloutHook(sessionId: string): void {
  if (completionHooks.get(sessionId)?.reportsFrom === "codex-rollout") completionHooks.delete(sessionId);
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
  origin?: string | undefined,
): Promise<void> {
  if (!SESSION_ID_RE.test(sessionId)) return;
  const registered = completionHooks.get(sessionId);
  if (!registered) return;
  if (source !== "teardown" && registered.reportsFrom !== source) return;
  if (source !== "teardown" && registered.origin !== undefined && registered.origin !== origin) return;
  completionHooks.delete(sessionId);
  await registered.hook(outcome);
}
