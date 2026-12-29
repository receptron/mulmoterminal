import type { WebSocket } from "ws";
import { tmuxHasSessionAsync, tmuxReclaimApplies, tmuxReclaimUnansweringSession } from "../infra/process/tmux.js";
import { createKeySerializer } from "../infra/async/serialize-per-key.js";
import { forgetEndedOrphan } from "../session/end-orphan.js";
import { ptys } from "../session/registry.js";
import { foreignTmuxSurvivorReason } from "../session/reaping/survivor-agent-guard.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { acceptTerminalConnection, clientStillConnected, type WsUpgradeRequest } from "./ws-accept.js";
import type { TerminalWsKind } from "./terminal-ws-path.js";

const psmuxConnections = createKeySerializer();

/** On psmux, one connection per requested session at a time, from its reclaim to its placement
 *  (#4187): a connection that read the server as alive is placed before another may end it. The
 *  socket is accepted first, so a connection that waits keeps the frames it is sent meanwhile. */
export function onePerPsmuxSession(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { requested, early } = acceptTerminalConnection(ws, req);
  if (requested === null || !tmuxReclaimApplies(requested)) return connect();
  return psmuxConnections(requested, async () => {
    // A socket that closed while it waited gives its turn up, rather than probing for nobody.
    if (clientStillConnected(ws, "psmux", requested, early)) await connect();
  });
}

/** Ends a psmux server that answers nothing (#4187) before anything reads tmux liveness, so the
 *  workspace check, the resume, the launcher and the worktree env all see a cold start. Null when
 *  there is nothing to do, so a real tmux goes on without an await. */
export function reclaimBeforeResolving(ws: WebSocket, kind: TerminalWsKind, requested: string | null, early: EarlyFrames): Promise<boolean> | null {
  if (requested === null || ptys.has(requested) || !tmuxReclaimApplies(requested)) return null;
  return reclaimIfUnanswering(ws, kind, requested, early);
}

async function reclaimIfUnanswering(ws: WebSocket, kind: TerminalWsKind, requested: string, early: EarlyFrames): Promise<boolean> {
  // The wrong-agent guard is asked only for a server about to be ended; another agent's survivor
  // is left for admission to refuse.
  const reclaim = await tmuxReclaimUnansweringSession(requested, {
    authorized: async () => !(await foreignTmuxSurvivorReason(kind, requested, tmuxHasSessionAsync)),
    connected: () => ws.readyState === ws.OPEN,
  });
  // Asked of the terminals again: one opened meanwhile is another run, and its hooks count.
  if (reclaim === "ended" && !ptys.has(requested)) forgetEndedOrphan(requested);
  return reclaim === "skipped" || clientStillConnected(ws, kind, requested, early);
}
