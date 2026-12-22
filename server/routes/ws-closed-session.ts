import type { WebSocket } from "ws";
import { HELD_MS_PARAM, SESSION_CLOSED_FRAME } from "../../common/heldSession.js";
import { tmuxHasSession } from "../infra/process/tmux.js";
import { closedWhileHeld, parseHeldMs } from "../session/closed-session-rules.js";
import { closedSessionsHydrated, sessionClosedAt } from "../session/closed-sessions.js";
import { ptys } from "../session/registry.js";
import { sendFrame } from "../session/ws-frames.js";
import { acceptTerminalConnection, type WsUpgradeRequest } from "./ws-accept.js";

const isRunning = (id: string): boolean => ptys.has(id) || tmuxHasSession(id);

/** Tells a cell left behind by a close that its session is closed, instead of resuming it (#4216). */
export async function unlessClosedWhileHeld(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { url, requested, early } = acceptTerminalConnection(ws, req);
  const heldMs = parseHeldMs(url.searchParams.get(HELD_MS_PARAM));
  if (requested === null || heldMs === null) return connect();
  const askedAt = Date.now();
  await closedSessionsHydrated;
  // A session that runs is never closed, whatever is remembered of it.
  if (!closedWhileHeld(sessionClosedAt(requested), heldMs, askedAt) || isRunning(requested)) return connect();
  console.log(`[ws] ${requested} was closed while this cell held it - not resuming`);
  early.discard();
  sendFrame(ws, { type: SESSION_CLOSED_FRAME });
  ws.close();
}
