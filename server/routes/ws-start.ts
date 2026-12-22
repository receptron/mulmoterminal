// Starting the terminal of an admitted connection.
import type { IPty } from "node-pty";
import type { WebSocket } from "ws";
import { messageOf } from "../errors.js";
import { closeMark, closesSoFar } from "../session/closed-sessions.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import type { PtyEntry } from "../session/types.js";
import { closeWithError } from "../session/ws-frames.js";
import type { TerminalSize } from "../../common/terminalSize.js";
import type { WsRouteDeps } from "./ws-routes.js";

// Put the browser's geometry on the pty the moment it exists. A pty is created at the server's
// default and learns the real size from the first `resize` frame — a SEPARATE message, which has to
// survive the spawn to be heard at all (#1178). Applying the URL's size here means the program
// inside never draws a frame at a size nobody asked for, and a lost first frame costs nothing.
// A reattach gets it too: the browser's current size is what that session should be at.
export function applyClientSize(term: IPty, size: TerminalSize | null, tag: string, sessionId: string): void {
  if (!size) return;
  try {
    term.resize(size.cols, size.rows);
  } catch (err) {
    // e.g. the pty exited between the spawn and here — the resize frame will retry it.
    console.warn(`[ws/${tag}] ${sessionId}: initial resize dropped: ${messageOf(err)}`);
  }
}

// Start the pty for a resolved session, then hand the socket to it — or fail the socket cleanly.
//
// One function for both agents because the ORDER is the fragile part, not the lines: the buffered
// early frames may only be replayed once the real message listener is installed, or a frame that
// lands mid-replay overtakes the ones before it (see early-frames.ts). Inlined, that rule was
// written as a comment on the codex path and nowhere on the launch path.
//
// `start` throwing is the spawn refusing — a missing CLI, a directory that vanished. The buffer is
// dropped rather than replayed: there is no pty to replay it into, and the socket is closing.
// `startFailureMessage` takes the error rather than being a fixed string, because what the user
// needs to read differs by cause: a pre-spawn diagnosis is already a sentence (#1063), anything
// else needs naming.
export function startAndWire(
  deps: Pick<WsRouteDeps, "handleClientFrame" | "handleClientClose">,
  ws: WebSocket,
  session: {
    id: string;
    tag: string;
    early: EarlyFrames;
    startFailureMessage: (err: unknown) => string;
    /** Where the session runs. On a reattach that is the live pty's directory, not the request's `?cwd=`. */
    cwd: string;
    /** The browser's own geometry, off the connect URL. */
    size?: TerminalSize | null;
  },
  start: () => PtyEntry,
): void {
  // Not sooner: an id the browser knows can be closed, and a page that has it takes its opening for done (#4216).
  announceSession(ws, session.id, session.cwd);
  let entry: PtyEntry;
  try {
    entry = start();
  } catch (err) {
    console.error(`[ws/${session.tag}] failed to start ${session.id}: ${messageOf(err)}`);
    session.early.discard();
    return closeWithError(ws, session.startFailureMessage(err));
  }
  applyClientSize(entry.term, session.size ?? null, session.tag, session.id);
  const deliver = (raw: { toString(): string }) => deps.handleClientFrame(entry, ws, raw, session.id);
  ws.on("message", deliver);
  ws.on("close", () => deps.handleClientClose(entry, ws, session.id));
  session.early.release(deliver);
}

// Tell the browser which session this is. What it sends meanwhile is already being collected —
// since the socket was accepted, not since here (acceptTerminalSocket).
function announceSession(ws: WebSocket, sessionId: string, cwd: string): void {
  ws.send(JSON.stringify({ type: "session", id: sessionId, cwd, closes: closeMark(closesSoFar()) }));
}
