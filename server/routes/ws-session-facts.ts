import { randomUUID } from "node:crypto";
import { tmuxHasSessionAsync } from "../infra/process/tmux.js";
import { resolveReattachableId } from "../session/list/session-resolve.js";
import { ptys } from "../session/registry.js";
import type { PtyEntry } from "../session/types.js";

/** What is still RUNNING under a requested id — the two facts every reattachable endpoint starts
 *  from, gathered in one place because they are asked in a fixed order and one of them costs a
 *  subprocess: the tmux probe shells out, so a same-process pty must short-circuit it.
 *
 *  `hasLivePty` is `!!live` rather than a separate `ptys.has`, which is what it always meant —
 *  the map holds no undefined entries — and saying it once removes the chance of the two answers
 *  parting company. */
export async function liveSessionFacts(requested: string | null): Promise<{ hasLivePty: boolean; live: PtyEntry | undefined; tmuxAlive: boolean }> {
  const live = requested ? ptys.get(requested) : undefined;
  const tmuxAlive = !live && !!requested && (await tmuxHasSessionAsync(requested));
  return { hasLivePty: !!live, live, tmuxAlive };
}

/** The session a self-identifying agent connects as: the id it will run under, the same-process
 *  pty to reattach if there is one, and the conversation to resume if there is one. */
export interface ResumableSession {
  sessionId: string;
  live: PtyEntry | undefined;
  resumeConversationId: string | null;
}

/** The session a self-identifying agent (codex, antigravity, grok) connects as.
 *
 *  All three mint their OWN conversation id and tell nobody, so the id the browser holds is a key
 *  this server minted and the conversation behind it has to be looked up. What differs between
 *  them is only that lookup — a map on disk, a probe, or both — so it arrives as `resumeIdFor`
 *  and everything around it is decided here.
 *
 *  claude is deliberately not one of these: it takes `--session-id`, so its id IS the
 *  conversation's and resolveClaudeSession answers a different question (resume from disk).
 */
export async function resolveResumableSession(
  requested: string | null,
  resumeIdFor: (facts: { hasLivePty: boolean; tmuxAlive: boolean }) => string | null,
): Promise<ResumableSession> {
  const { hasLivePty, live, tmuxAlive } = await liveSessionFacts(requested);
  const resumeConversationId = resumeIdFor({ hasLivePty, tmuxAlive });
  const { sessionId } = resolveReattachableId(requested, { hasLivePty, tmuxAlive, canResume: !!resumeConversationId }, randomUUID);
  return { sessionId, live, resumeConversationId };
}
