// Whether a terminal connection may go on, decided before anything else runs for it.
import type { WebSocket } from "ws";
import { tmuxHasSession, tmuxReclaimUnansweringSession } from "../infra/process/tmux.js";
import { ptys } from "../session/registry.js";
import { closeWithError } from "../session/ws-frames.js";
import type { TerminalWsKind } from "./terminal-ws-path.js";

// A directory was named and cannot be entered. For a FRESH start that is the end of it: this is
// the refusal `ptySpawn` would have made (#1078), moved to the only place it can still happen —
// `resolveWorkspace` used to swap the path for the default workspace first, so the terminal came
// up silently in another project and #1146 had no symptom but "it opened somewhere else" (#1151).
//
// A reattach is let through with a warning, exactly as `refuseUnusableCwd` lets one through:
// shutting someone out of an agent that is still running because they moved its directory would
// be a worse bug than the one being reported. It runs no new program, and the cwd it reports
// comes from the live PTY rather than from this request (effectiveSessionCwd).
export function refuseUnusableWorkspace(ws: WebSocket, kind: TerminalWsKind, unusable: string | null, requested: string | null): boolean {
  if (!unusable) return false;
  if (requested && (ptys.has(requested) || tmuxHasSession(requested))) {
    console.warn(`[ws/${kind}] attaching ${requested} despite an unusable ?cwd= — ${unusable}`);
    return false;
  }
  console.warn(`[ws/${kind}] refusing to start — ${unusable}`);
  closeWithError(ws, unusable);
  return true;
}

// The entry every agent connection that may name a session goes through. A psmux server that has
// stopped answering (#4187) is ended first, so everything after this reads its session as gone and
// resumes, instead of attaching to it forever. A session this process already holds is reachable.
export async function admitRequestedSession(ws: WebSocket, kind: TerminalWsKind, unusable: string | null, requested: string | null): Promise<boolean> {
  if (requested && !ptys.has(requested)) await tmuxReclaimUnansweringSession(requested);
  return refuseUnusableWorkspace(ws, kind, unusable, requested);
}
