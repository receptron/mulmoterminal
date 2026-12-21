import type { WebSocket } from "ws";
import { tmuxHasSessionAsync, tmuxReclaimApplies, tmuxReclaimUnansweringSession } from "../infra/process/tmux.js";
import { ptys } from "../session/registry.js";
import { foreignTmuxSurvivorReason } from "../session/reaping/survivor-agent-guard.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { clientStillConnected } from "./ws-accept.js";
import { sessionConnects } from "./session-connects.js";
import type { TerminalWsKind } from "./terminal-ws-path.js";

// How many times a session's psmux server has been ended, and the count each connection saw when
// it went on to read the session's state. A connection whose count moved decided for a server
// that is gone.
const serversEnded = new Map<string, number>();
const countSeen = new WeakMap<WebSocket, { sessionId: string; ended: number }>();

/** Ends a psmux server that answers nothing (#4187) before anything reads tmux liveness, so the
 *  workspace check, the resume, the launcher and the worktree env all see a cold start. A wrong
 *  agent's survivor is left alone, for admission to refuse. Null when there is nothing to do,
 *  so a real tmux goes on without an await. */
export function reclaimBeforeResolving(ws: WebSocket, kind: TerminalWsKind, requested: string | null, early: EarlyFrames): Promise<boolean> | null {
  if (requested === null || !tmuxReclaimApplies(requested)) return null;
  return sessionConnects(requested, async () => {
    const carryOn = await reclaimIfUnanswering(ws, kind, requested, early);
    countSeen.set(ws, { sessionId: requested, ended: serversEnded.get(requested) ?? 0 });
    return carryOn;
  });
}

async function reclaimIfUnanswering(ws: WebSocket, kind: TerminalWsKind, requested: string, early: EarlyFrames): Promise<boolean> {
  if (ptys.has(requested) || (await foreignTmuxSurvivorReason(kind, requested, tmuxHasSessionAsync))) return true;
  const reclaim = await tmuxReclaimUnansweringSession(requested, () => ws.readyState === ws.OPEN);
  if (reclaim === "ended") serversEnded.set(requested, (serversEnded.get(requested) ?? 0) + 1);
  return reclaim === "skipped" || clientStillConnected(ws, kind, requested, early);
}

/** Inside the session's connect turn: true, with the socket closed so its client reconnects, when
 *  another connection ended this session's server after this one read it. Its decisions were an
 *  attach's, and the reconnect makes them again for the server that is gone. */
export function serverEndedSinceResolving(ws: WebSocket, kind: TerminalWsKind, sessionId: string, early: EarlyFrames): boolean {
  const seen = countSeen.get(ws);
  if (seen?.sessionId !== sessionId || (serversEnded.get(sessionId) ?? 0) === seen.ended) return false;
  console.log(`[ws/${kind}] ${sessionId}: its psmux server was ended by another connection meanwhile — closing so the client reconnects`);
  early.discard();
  ws.close();
  return true;
}
