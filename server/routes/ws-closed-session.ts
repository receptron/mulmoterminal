import type { WebSocket } from "ws";
import { CONTINUES_PARAM, OPENING_PARAM, SESSION_CLOSED_FRAME } from "../../common/closedSession.js";
import { SESSION_ID_RE } from "../config/env.js";
import { tmuxHasSessionAsync } from "../infra/process/tmux.js";
import {
  closedSessionsHydrated,
  closedSinceOpening,
  closesSoFar,
  forgetSessionClosed,
  isSessionClosed,
  lastCloseOf,
  rememberClosedLike,
} from "../session/closed-sessions.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { ptys } from "../session/registry.js";
import { sendFrame } from "../session/ws-frames.js";
import { acceptTerminalConnection, type WsUpgradeRequest } from "./ws-accept.js";
import { onePerPsmuxSession } from "./ws-psmux-reclaim.js";

const isRunning = async (id: string): Promise<boolean> => ptys.has(id) || (await tmuxHasSessionAsync(id));

interface Arrival {
  requested: string | null;
  closesBefore: number;
  isOpening: boolean;
}
const arrivals = new WeakMap<object, Arrival>();

function tellClosed(ws: WebSocket, id: string, early: EarlyFrames): void {
  console.log(`[ws] ${id} was closed - not starting it again for its old cell`);
  early.discard();
  sendFrame(ws, { type: SESSION_CLOSED_FRAME });
  ws.close();
}

const openingOf = (asked: URLSearchParams): string | null => {
  const opening = asked.get(OPENING_PARAM);
  return opening !== null && SESSION_ID_RE.test(opening) ? opening : null;
};
const goesOn = (asked: URLSearchParams): boolean => asked.get(CONTINUES_PARAM) === "1";

/** Whether a close outranks what this connection asks for: it goes on with the session, or retries an opening the close
 *  came after. */
function yieldsToClose(asked: URLSearchParams, id: string): boolean {
  const opening = openingOf(asked);
  return opening === null ? goesOn(asked) : closedSinceOpening(id, opening);
}

/** Tells a cell left behind by a close that its session is closed, instead of resuming it (#4216). */
export async function unlessClosed(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { url, requested, early } = acceptTerminalConnection(ws, req);
  // An older page says neither. It would connect again after a `closed`, so it is never told of one.
  if (requested !== null && openingOf(url.searchParams) === null && !goesOn(url.searchParams)) return connect();
  arrivals.set(ws, { requested, closesBefore: closesSoFar(), isOpening: openingOf(url.searchParams) !== null });
  if (requested === null || !yieldsToClose(url.searchParams, requested)) return connect();
  await closedSessionsHydrated;
  // A session that runs is never closed, whatever is remembered of it; and it can be opened again during the probe.
  if (!isSessionClosed(requested) || (await isRunning(requested)) || !isSessionClosed(requested)) return connect();
  tellClosed(ws, requested, early);
}

/** What every endpoint that can resume a session connects through. */
export const connectSession = (ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> =>
  unlessClosed(ws, req, () => onePerPsmuxSession(ws, req, connect));

/** The user's opening takes back an earlier close as the browser is told of the session, not at the start: from then on its
 *  page goes on with the session, and a connection lost before the start must not be answered `closed`. One already lost
 *  hears nothing. When another session is started for the one asked for, that one stays closed. */
export function takeBackClose(ws: WebSocket, sessionId: string): void {
  const arrival = arrivals.get(ws);
  if (!arrival?.isOpening || ws.readyState !== ws.OPEN) return;
  if (lastCloseOf(sessionId) <= arrival.closesBefore) forgetSessionClosed(sessionId);
}

/** The same for a close that came while the connection was being prepared, of the session asked for or of the one it is
 *  about to start. Asked last, with nothing awaited between the answer and the start, since the start would take the
 *  close back. */
export function closedWhilePreparing(ws: WebSocket, sessionId: string, early: EarlyFrames): boolean {
  const arrival = arrivals.get(ws);
  if (!arrival) return false;
  const isClosed = (id: string): boolean => lastCloseOf(id) > arrival.closesBefore;
  const { requested } = arrival;
  const closed = [sessionId, requested].find((id) => id !== null && isClosed(id));
  if (!closed) return false;
  // The page may have been told of this one already, and would go on with it.
  if (closed !== sessionId) rememberClosedLike(closed, sessionId);
  tellClosed(ws, sessionId, early);
  return true;
}
