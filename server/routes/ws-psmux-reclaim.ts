import type { WebSocket } from "ws";
import { tmuxReclaimApplies, tmuxReclaimUnansweringSession } from "../infra/process/tmux.js";
import { ptys } from "../session/registry.js";
import { foreignTmuxSurvivorReason } from "../session/reaping/survivor-agent-guard.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { clientStillConnected } from "./ws-accept.js";
import { sessionConnects } from "./session-connects.js";
import type { TerminalWsKind } from "./terminal-ws-path.js";

/** Ends a psmux server that answers nothing (#4187) before anything reads tmux liveness, so the
 *  workspace check, the resume, the launcher and the worktree env all see a cold start. A wrong
 *  agent's survivor is left alone, for admission to refuse. */
export async function reclaimBeforeResolving(ws: WebSocket, kind: TerminalWsKind, requested: string | null, early: EarlyFrames): Promise<boolean> {
  if (requested === null || !tmuxReclaimApplies(requested)) return true;
  return sessionConnects(requested, async () => {
    if (ptys.has(requested) || (await foreignTmuxSurvivorReason(kind, requested))) return true;
    const reclaim = await tmuxReclaimUnansweringSession(requested, () => ws.readyState === ws.OPEN);
    return reclaim === "skipped" || clientStillConnected(ws, kind, requested, early);
  });
}
