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
  rememberStandIn,
} from "../session/closed-sessions.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { ptys } from "../session/registry.js";
import { sendFrame } from "../session/ws-frames.js";
import { acceptTerminalConnection, type WsUpgradeRequest } from "./ws-accept.js";
import { onceBack } from "./ws-coming-back.js";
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
  // An older page says neither. It would connect again after a `closed`, so it is never told of one for a session it names.
  if (requested !== null && openingOf(url.searchParams) === null && !goesOn(url.searchParams)) return connect();
  arrivals.set(ws, { requested, closesBefore: closesSoFar(), isOpening: openingOf(url.searchParams) !== null });
  if (requested === null || !yieldsToClose(url.searchParams, requested)) return connect();
  await closedSessionsHydrated;
  // A session that runs is never closed, whatever is remembered of it; and it can be opened again during the probe.
  if (!isSessionClosed(requested) || (await isRunning(requested)) || !isSessionClosed(requested)) return connect();
  tellClosed(ws, requested, early);
}

/** What every endpoint that can resume a session connects through. */
export function connectSession(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { searchParams } = acceptTerminalConnection(ws, req).url;
  const connectNow = (): Promise<void> => unlessClosed(ws, req, () => onePerPsmuxSession(ws, req, connect));
  // What the user opens is not kept waiting.
  return goesOn(searchParams) ? onceBack(ws, req, connectNow) : connectNow();
}

/** The same for a close that came while the connection was being prepared, of the session asked for or of the one it is
 *  about to start. Asked last, with nothing awaited between the answer and the start, since the start would take the
 *  close back. */
export function closedWhilePreparing(ws: WebSocket, sessionId: string, early: EarlyFrames): boolean {
  const arrival = arrivals.get(ws);
  if (!arrival) return false;
  const isClosed = [sessionId, arrival.requested].some((id) => id !== null && lastCloseOf(id) > arrival.closesBefore);
  if (isClosed) tellClosed(ws, sessionId, early);
  return isClosed;
}

/** Asked just before the browser is told of the session, since from then on its page goes on with that one, whether or
 *  not it has started. So the user's opening takes back an earlier close here, and a session standing in for the one
 *  asked for is tied to it. A page already gone hears nothing. */
export function closedBeforeTold(ws: WebSocket, sessionId: string, early: EarlyFrames): boolean {
  const arrival = arrivals.get(ws);
  if (!arrival || ptys.has(sessionId)) return false;
  if (closedWhilePreparing(ws, sessionId, early)) return true;
  if (ws.readyState !== ws.OPEN) return false;
  if (arrival.isOpening) forgetSessionClosed(sessionId);
  if (arrival.requested !== null && arrival.requested !== sessionId) rememberStandIn(sessionId, arrival.requested);
  return false;
}
