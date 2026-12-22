import type { WebSocket } from "ws";
import { CONTINUES_PARAM, SESSION_CLOSED_FRAME } from "../../common/closedSession.js";
import { tmuxHasSession } from "../infra/process/tmux.js";
import { closedSessionsHydrated, closesOf, isSessionClosed } from "../session/closed-sessions.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { ptys } from "../session/registry.js";
import { sendFrame } from "../session/ws-frames.js";
import { acceptTerminalConnection, type WsUpgradeRequest } from "./ws-accept.js";

const isRunning = (id: string): boolean => ptys.has(id) || tmuxHasSession(id);

const askedFor = new WeakMap<object, { id: string; closes: number }>();

function tellClosed(ws: WebSocket, id: string, early: EarlyFrames): void {
  console.log(`[ws] ${id} was closed - not starting it again for its old cell`);
  early.discard();
  sendFrame(ws, { type: SESSION_CLOSED_FRAME });
  ws.close();
}

/** Tells a cell left behind by a close that its session is closed, instead of resuming it (#4216). */
export async function unlessClosed(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { url, requested, early } = acceptTerminalConnection(ws, req);
  if (requested === null) return connect();
  askedFor.set(ws, { id: requested, closes: closesOf(requested) });
  if (url.searchParams.get(CONTINUES_PARAM) !== "1") return connect();
  await closedSessionsHydrated;
  // A session that runs is never closed, whatever is remembered of it.
  if (!isSessionClosed(requested) || isRunning(requested)) return connect();
  tellClosed(ws, requested, early);
}

/** The same for a close that came while the connection was being prepared. Asked last, with nothing awaited between
 *  the answer and the start, since the start would take the close back. */
export function closedWhilePreparing(ws: WebSocket, early: EarlyFrames): boolean {
  const asked = askedFor.get(ws);
  if (!asked || closesOf(asked.id) === asked.closes) return false;
  tellClosed(ws, asked.id, early);
  return true;
}
