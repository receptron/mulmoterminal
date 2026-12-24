// What happens on a terminal connection once it exists: handing a live PTY to a new
// socket, dispatching the frames a browser sends, and deciding the PTY's fate when the
// socket goes away. Split from index.ts (#548 step 3d) — shared by every terminal
// endpoint (/ws, /ws/launch, /ws/codex), so it comes out ahead of the handlers.
//
// The reap decisions stay in index.ts and arrive as deps: they read activity state and
// schedule timers that outlive any one connection.
import { MARKED_UNREAD_EVENT } from "../../../common/markedUnread.js";
import type { IPty } from "node-pty";
import type { WebSocket } from "ws";
import { messageOf } from "../../errors.js";
import { isResizeFrame } from "../ws-frames.js";
import { resizeDecision, type PtySize } from "./held-width.js";
import { isRecord } from "../../../common/isRecord.js";
import { boundedTail, stripTerminalQueries, terminalModePrefix } from "./terminal-replay.js";
import type { PtyEntry } from "../types.js";
import { noteInput } from "../write-to-session.js";
import { ptys } from "../registry.js";

/** A frame as it arrives off the socket. Only `toString()` is used — ws hands us a
 *  Buffer, and narrowing to this lets a test pass one without a live connection. */
export type WireFrame = { toString(): string };

export interface ConnectionDeps {
  /** How much of a session's buffer the replay may carry. The buffer itself runs over it
   *  (PtyEntry.buffer), so the bound is applied here, on the way out. */
  outputBufferLimit: number;
  /** A reattach inside the grace window keeps the session alive. */
  cancelReap: (id: string) => void;
  /** Explicit close from the client — tear down now, don't wait out the grace. */
  reap: (id: string) => void;
  setWaiting: (id: string, waiting: boolean, event?: string) => void;
  /** A dialog opened: `waiting` under the dialog label, written even over an unread mark. */
  raiseDialog: (id: string) => void;
  /** Whether the session is stopped on a dialog its agent reported. Asked when a terminal is
   *  COVERED (see applyViewFrame); absent means nothing is reconciled. */
  permissionPending?: (id: string) => Promise<boolean>;
  /** Socket gone: keep, grace, or reap according to what the session was doing. */
  armReapForDetached: (id: string) => void;
  /** The screen-buffer / mouse modes this session's pane is in right now, for the replay to
   *  re-establish (#1073). Empty when there is nothing to restore. */
  terminalModesOf: (id: string) => readonly number[];
  /** Ask tmux to repaint the whole pane, so a reattached browser stops showing whatever the
   *  replayed delta window happened to reconstruct (#1073). `clientPid` identifies OUR tmux client
   *  among the several a session can carry — it is the pty's own pid. */
  redrawTerminal: (id: string, clientPid: number) => void;
  /** Check, once the resize burst settles, that tmux's window really is the size the browser
   *  asked for — and force it if not. A repaint cannot fix a window that is genuinely too small,
   *  and nothing else closes that gap (#957, session/pty/tmux-size-sync.ts). */
  checkTerminalSize: (id: string, size: { cols: number; rows: number }) => void;
  /** Re-verify the window against the size the browser last asked for, with no new resize frame to
   *  hang off. Every check used to need one, so a window that drifted — or was never corrected
   *  because the frame that would have corrected it went missing — had nothing to notice (#1178). */
  recheckTerminalSize: (id: string) => void;
  /** The socket is gone, so a settling size check has nobody to repair the screen for. */
  cancelTerminalSizeCheck: (id: string) => void;
  /** Input reached the pane, which is the only thing that moves it in or out of copy-mode (#2207).
   *  `fresh` is for a new socket, which has been told nothing yet. */
  checkPaneMode: (id: string, fresh?: boolean) => void;
  /** Leave copy-mode without writing to the program, and have LEFT it on return: the next input
   *  frame is written straight after, and tmux eats it if the pane is still in the mode. Typed
   *  `undefined` rather than `void` so an async implementation is a type error. */
  exitCopyMode: (id: string) => undefined;
  /** Whether a new width waits (`holdsWidth`): applied once that stops. Absent means never. */
  holdsWidth?: (id: string) => boolean;
}

// The one place a browser's bytes become data. Answers a plain record so every field below is
// read through a check — `JSON.parse` alone hands back `any`, which would put the whole frame,
// including whatever gets written to the PTY, outside the type checker.
function parseClientFrame(raw: WireFrame): Record<string, unknown> | null {
  try {
    const msg: unknown = JSON.parse(raw.toString());
    return isRecord(msg) ? msg : null; // not an object — never write arbitrary payloads to the PTY
  } catch {
    return null; // not JSON at all
  }
}

// browser -> command PTY. Like handleClientFrame but for the session-less command
// terminal: only input/resize (no terminate/session machinery).
export function handleCommandFrame(term: IPty, raw: WireFrame) {
  const msg = parseClientFrame(raw);
  if (!msg) return;
  try {
    if (msg.type === "input" && typeof msg.data === "string") {
      term.write(msg.data);
    } else if (isResizeFrame(msg)) {
      term.resize(msg.cols, msg.rows);
    }
  } catch (err) {
    console.warn(`[ws/run] dropped message: ${messageOf(err)}`);
  }
}

// The newest view frame that covered a terminal, until the user looks at the cell or marks it again.
const coveredBy = new WeakMap<PtyEntry, object>();

// Reading the screen takes a moment, in which the cell can come back into view or be gone.
async function raiseStandingDialog(entry: PtyEntry, sessionId: string, deps: Pick<ConnectionDeps, "raiseDialog" | "permissionPending">): Promise<void> {
  const cover = {};
  coveredBy.set(entry, cover);
  try {
    const isPending = await deps.permissionPending?.(sessionId);
    if (isPending && coveredBy.get(entry) === cover && ptys.get(sessionId) === entry) deps.raiseDialog(sessionId);
  } catch (err) {
    console.warn(`[ws] could not tell whether ${sessionId} waits on a dialog: ${messageOf(err)}`);
  }
}

// The user's focus moved onto/off a pane (a grid cell zoomed/opened, or blurred). An active pane
// suppresses the attention flag and marks it read; an inactive grid cell can surface blocked/done
// among its siblings.
//
// Coming into view is also when a wrong terminal size is worth catching: the user is looking at
// this pane, and is not typing into it yet. Until #1178 the size was only ever checked when a
// resize frame arrived, so a pane that never got one had nothing to notice.
//
// `covered` is the one case where LEAVING view has something to do. A viewed pane suppresses
// "blocked", since the dialog is on the screen in front of the user — so a dialog that opened while
// the terminal was viewed never raised the flag. Drawing the chat view over that terminal hides the
// dialog and leaves the session reading "working", with the chat free to type into it. So a frame
// that says the pane is now covered raises what was suppressed. Only that frame: a pane that merely
// lost focus keeps today's behaviour, where zooming out does not turn a cell amber.
function applyViewFrame(
  entry: PtyEntry,
  sessionId: string,
  view: { active: boolean; covered: boolean },
  deps: Pick<ConnectionDeps, "setWaiting" | "raiseDialog" | "recheckTerminalSize" | "checkPaneMode" | "permissionPending">,
): void {
  entry.active = view.active;
  coveredBy.delete(entry);
  if (!view.active) {
    if (view.covered) void raiseStandingDialog(entry, sessionId, deps);
    return;
  }
  deps.setWaiting(sessionId, false);
  if (!entry.tmux) return;
  deps.recheckTerminalSize(sessionId);
  deps.checkPaneMode(sessionId);
}

// The user marked the session unread (or read) from the roster's row menu (#2299). Unread reads as
// done, never blocked: `Notification` would claim the agent waits on a dialog that is not there.
// Read passes no event, so the row keeps the label it had.
function applyAttentionFrame(entry: PtyEntry, sessionId: string, waiting: boolean, deps: Pick<ConnectionDeps, "setWaiting">): void {
  coveredBy.delete(entry);
  deps.setWaiting(sessionId, waiting, waiting ? MARKED_UNREAD_EVENT : undefined);
}

// Announced before it is written: this is what tells an in-flight answer that the person at the
// keyboard has typed, so it stops rather than finishing its keystrokes into whatever the screen
// became (#1685). The write itself stays on the entry we already hold.
//
// Terminal REPLIES do not count. The emulator answers the application's own queries on this
// channel — device attributes, colours, cursor position, focus — and counting those as typing
// refused every answer from the question pane after any attach or theme read (#1693). A MOUSE report
// does count: a click can pick an option in the dialog. The split an escape sequence can arrive in
// is handled per session, in noteInput.
//
// Input is also the only thing that moves a tmux pane in or out of copy-mode (#2207), so it asks.
function applyInputFrame(entry: PtyEntry, sessionId: string, data: string, deps: Pick<ConnectionDeps, "checkPaneMode">): void {
  noteInput(sessionId, data, entry.tmux ? entry.term.pid : undefined);
  entry.term.write(data);
  if (entry.tmux) deps.checkPaneMode(sessionId);
}

type ResizeDeps = Pick<ConnectionDeps, "redrawTerminal" | "checkTerminalSize">;

/** The size this server last gave the pty, or the one it was spawned at. */
function appliedSizeOf(entry: PtyEntry): PtySize | null {
  if (entry.appliedSize) return entry.appliedSize;
  const { cols, rows } = entry.term;
  return Number.isInteger(cols) && Number.isInteger(rows) ? { cols, rows } : null;
}

// The size the browser asked for, or only its height while the width is held (#2943).
function applyResizeFrame(entry: PtyEntry, sessionId: string, size: PtySize, deps: ResizeDeps & Pick<ConnectionDeps, "holdsWidth">): void {
  const decision = resizeDecision(deps.holdsWidth?.(sessionId) ?? false, appliedSizeOf(entry), size);
  entry.heldSize = decision.held;
  resizePty(entry, sessionId, decision.apply, deps);
}

/** The hold ended (the turn ended, or a dialog opened): the width held back goes to the pty now. */
export function releaseHeldSize(entry: PtyEntry, sessionId: string, deps: ResizeDeps): void {
  const held = entry.heldSize;
  if (!held) return;
  entry.heldSize = null;
  resizePty(entry, sessionId, held, deps);
}

function resizePty(entry: PtyEntry, sessionId: string, size: PtySize, deps: ResizeDeps): void {
  entry.term.resize(size.cols, size.rows);
  entry.appliedSize = { cols: size.cols, rows: size.rows };
  // A size that CHANGED already makes tmux redraw; one that matches what the pty had leaves
  // it silent, and the reattached browser would keep the half-built screen forever — the
  // alternate buffer it now restores into does not reflow, so no later resize repairs it.
  if (entry.redrawPending) {
    entry.redrawPending = false;
    deps.redrawTerminal(sessionId, entry.term.pid);
  }
  // And a repaint is only worth as much as the window it repaints: the same silence means
  // tmux can be left believing in a size the client abandoned long ago (#957).
  if (entry.tmux) deps.checkTerminalSize(sessionId, { cols: size.cols, rows: size.rows });
}

// A page sends one when its config lands and one when a late width table does; a few more covers a
// config reload, and the cap stops a socket from running tmux on every frame.
const CLIENT_REDRAWS_PER_SOCKET = 8;

function applyRedrawFrame(entry: PtyEntry, sessionId: string, deps: Pick<ConnectionDeps, "redrawTerminal">): void {
  const used = entry.clientRedraws ?? 0;
  if (used >= CLIENT_REDRAWS_PER_SOCKET) return;
  entry.clientRedraws = used + 1;
  deps.redrawTerminal(sessionId, entry.term.pid);
}

export function createConnectionHandlers(deps: ConnectionDeps) {
  // Reattach a live background PTY to a new socket: drop any stale socket, swap in
  // the new one, and replay the buffered tail for context.
  function reattachPty(entry: PtyEntry, ws: WebSocket, sessionId: string): PtyEntry {
    deps.cancelReap(sessionId); // a reattach within the grace window keeps the session
    console.log(`[ws] reattach ${sessionId} (pid=${entry.term.pid})`);
    // Drop any socket still attached (e.g. the same session open in another tab).
    // Tell it it's been superseded FIRST so it stops instead of auto-reconnecting —
    // otherwise two clients on one session ping-pong (each reattach kicks the other,
    // the kicked one reconnects, …) into a storm.
    if (entry.ws && entry.ws !== ws && entry.ws.readyState === entry.ws.OPEN) {
      try {
        entry.ws.send(JSON.stringify({ type: "superseded" }));
      } catch {
        // socket already going away — closing below is enough
      }
      entry.ws.close();
    }
    entry.ws = ws;
    entry.clientRedraws = 0;
    if (ws.readyState === ws.OPEN) {
      // The replay is a bounded TAIL, and the modes an app sets once at startup — the alternate
      // buffer above all — fell off its front long ago. Restore them first, or the browser draws
      // this into the normal buffer and the wheel stops reaching the app (#1073).
      // A tmux session asks tmux; a non-tmux session uses modes tracked from the byte stream
      // (#1972) — without this, the browser replays into the normal buffer and the same output
      // is drawn multiple times with garbled interleaving.
      const modes = entry.tmux ? deps.terminalModesOf(sessionId) : (entry.modeTracker?.modes() ?? []);
      const prefix = terminalModePrefix(modes);
      // Cut to the bound BEFORE stripping: the buffer runs over it (PtyEntry.buffer), and the
      // strip is five regex passes that would otherwise sweep the overrun as well.
      // Stripping keeps xterm from re-answering the replayed queries as stray input (e.g. a DA
      // reply surfacing as "0;276;0c" in the prompt) — see terminal-replay.ts.
      const data = prefix + stripTerminalQueries(boundedTail(entry.buffer, deps.outputBufferLimit));
      // Whatever is queued for the next batched frame is already in that replay, so sending it
      // too would draw it twice.
      entry.output?.discard();
      if (data) ws.send(JSON.stringify({ type: "output", data }));
      // What that replay draws is only the part of the screen that changed inside the window, so
      // the real screen is asked for once the client reports the size it settled at, below.
      if (entry.tmux) {
        entry.redrawPending = true;
        deps.checkPaneMode(sessionId, true);
      }
    }
    return entry;
  }

  // browser -> PTY. The protocol is client-controlled, so validate every frame
  // before touching node-pty (bad cols/rows or non-string input can throw).
  function handleClientFrame(entry: PtyEntry, ws: WebSocket, raw: WireFrame, sessionId: string) {
    // Ignore frames from a socket that a newer client has already superseded.
    if (entry.ws !== ws) return;
    const msg = parseClientFrame(raw);
    if (!msg) return;
    try {
      if (msg.type === "terminate") {
        // Explicit close (the cell's close button) — reap now instead of waiting out the
        // disconnect grace window, so the session slot frees immediately.
        deps.reap(sessionId);
      } else if (msg.type === "view" && typeof msg.active === "boolean") {
        applyViewFrame(entry, sessionId, { active: msg.active, covered: msg.covered === true }, deps);
      } else if (msg.type === "attention" && typeof msg.waiting === "boolean") {
        applyAttentionFrame(entry, sessionId, msg.waiting, deps);
      } else if (msg.type === "input" && typeof msg.data === "string") {
        applyInputFrame(entry, sessionId, msg.data, deps);
      } else if (msg.type === "exitCopyMode" && entry.tmux) {
        deps.exitCopyMode(sessionId);
      } else if (msg.type === "redraw" && entry.tmux) {
        applyRedrawFrame(entry, sessionId, deps);
      } else if (isResizeFrame(msg)) {
        applyResizeFrame(entry, sessionId, msg, deps);
      }
    } catch (err) {
      // e.g. a write/resize that races the PTY exiting — drop it, never crash.
      console.warn(`[ws] dropped message for ${sessionId}: ${messageOf(err)}`);
    }
  }

  // Socket closed: detach it and decide the PTY's fate by activity — working stays
  // alive, needs-the-user gets a long grace, idle gets the short grace.
  function handleClientClose(entry: PtyEntry, ws: WebSocket, sessionId: string) {
    // Ignore if a newer client already reattached to this session.
    if (entry.ws !== ws) return;
    entry.ws = null;
    deps.cancelTerminalSizeCheck(sessionId);
    // A session with no live socket is by definition not being viewed. Clear `active`
    // so an UNCLEAN disconnect (crash / network drop / killed tab, where the client
    // can't send `view active:false`) can't leave the attention flag suppressed until
    // reconnect. A reattach re-asserts `active` (attach default + the client's view frame).
    entry.active = false;
    // Keep a working session alive indefinitely, give a session that needs the user
    // the long grace, and reap a genuinely idle one after the short grace. A reload
    // reconnects in a moment and re-attaches (cancelling the reap) regardless.
    console.log(`[ws] disconnected ${sessionId}`);
    deps.armReapForDetached(sessionId);
  }
  return { reattachPty, handleClientFrame, handleClientClose };
}
