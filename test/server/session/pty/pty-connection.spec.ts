// @vitest-environment node
import { afterEach, describe, it, expect, vi } from "vitest";
import { createConnectionHandlers, handleCommandFrame } from "../../../../server/session/pty/pty-connection.js";
import type { PtyEntry } from "../../../../server/session/types.js";
import { TerminalModeTracker } from "../../../../server/session/pty/terminal-mode-tracker.js";
import { wireBufferedOutput } from "../../../../server/session/pty/output-relay.js";
import { otherWriteCount, stopWatchingOtherWrites, watchOtherWrites } from "../../../../server/session/write-to-session";

const OPEN = 1;
const CLOSED = 3;
const SESSION = "11111111-2222-3333-4444-555555555555";
// Input to a tmux cell has the real tmux asked where it goes, a moment later.
afterEach(() => stopWatchingOtherWrites(SESSION));
// Bigger than anything these specs replay, so the bound never truncates what they assert.
const OUTPUT_BUFFER_LIMIT = 64 * 1024;

// Records what the PTY and the socket were asked to do, so a frame's effect can be
// asserted without a real terminal or connection.
function fakeTerm() {
  const writes: string[] = [];
  const resizes: Array<[number, number]> = [];
  return {
    writes,
    resizes,
    term: {
      pid: 4242,
      write: (d: string) => {
        writes.push(d);
      },
      resize: (cols: number, rows: number) => {
        resizes.push([cols, rows]);
      },
    },
  };
}

function fakeSocket(readyState = OPEN) {
  const sent: string[] = [];
  let closed = 0;
  return {
    sent,
    closeCount: () => closed,
    parsed: () => sent.map((s) => JSON.parse(s)),
    ws: {
      readyState,
      OPEN,
      send: (d: string) => {
        sent.push(d);
      },
      close: () => {
        closed++;
      },
    },
  };
}

function setup(terminalModes: readonly number[] = []) {
  const calls: string[] = [];
  const handlers = createConnectionHandlers({
    outputBufferLimit: OUTPUT_BUFFER_LIMIT,
    cancelReap: (id) => calls.push(`cancelReap:${id}`),
    reap: (id) => calls.push(`reap:${id}`),
    setWaiting: (id, waiting, event) => calls.push([`setWaiting:${id}:${waiting}`, event].filter(Boolean).join(":")),
    raiseDialog: (id) => calls.push(`raiseDialog:${id}`),
    armReapForDetached: (id) => calls.push(`armReap:${id}`),
    terminalModesOf: (id) => {
      calls.push(`terminalModes:${id}`);
      return terminalModes;
    },
    redrawTerminal: (id, clientPid) => calls.push(`redraw:${id}:${clientPid}`),
    checkTerminalSize: (id, { cols, rows }) => calls.push(`sizeCheck:${id}:${cols}x${rows}`),
    recheckTerminalSize: (id) => calls.push(`sizeRecheck:${id}`),
    cancelTerminalSizeCheck: (id) => calls.push(`sizeCheckCancel:${id}`),
    checkPaneMode: (id, fresh) => calls.push(`paneMode:${id}${fresh ? ":fresh" : ""}`),
    exitCopyMode: (id) => {
      calls.push(`exitCopyMode:${id}`);
    },
  });
  return { ...handlers, calls };
}

// PtyEntry carries fields these handlers never touch; the fakes model the ones they do.
function entryWith(over: Partial<PtyEntry> = {}) {
  const { term } = fakeTerm();
  return { term, ws: null, buffer: "", cwd: "/ws", active: false, agent: "claude", ...over } as unknown as PtyEntry;
}

describe("handleClientFrame", () => {
  const frame = (o: unknown) => JSON.stringify(o);

  it("writes an input frame to the pty", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "ls\r" }), SESSION);
    expect(t.writes).toEqual(["ls\r"]);
  });

  // The keystroke is also ANNOUNCED, which is what stops an answer that is mid-sequence from
  // typing the rest of its keys into whatever the user's own input turned the screen into (#1685).
  // Counted only while an answer is listening — otherwise every session the process ever served
  // would keep a counter nobody reads.
  it("announces the keystroke so an in-flight answer yields to it", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });

    handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "x" }), SESSION);
    expect(otherWriteCount(SESSION)).toBe(0); // nobody answering: nothing kept

    watchOtherWrites(SESSION, "toolu_1");
    try {
      handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "y" }), SESSION);
      expect(otherWriteCount(SESSION)).toBe(1);
    } finally {
      stopWatchingOtherWrites(SESSION);
    }
    expect(otherWriteCount(SESSION)).toBe(0); // and forgotten again
  });

  // The emulator answers the application's queries on this channel — device attributes, colours,
  // mouse, focus. Counting those as typing refused every answer from the question pane (#1693).
  it("does not count a terminal reply as the user typing", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });

    watchOtherWrites(SESSION, "toolu_1");
    try {
      handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "\u001b[?1;2c" }), SESSION);
      expect(otherWriteCount(SESSION)).toBe(0);
      expect(t.writes).toContain("\u001b[?1;2c"); // still delivered to the terminal

      handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "x" }), SESSION);
      expect(otherWriteCount(SESSION)).toBe(1);
    } finally {
      stopWatchingOtherWrites(SESSION);
    }
  });

  it("resizes on a valid resize frame", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 100, rows: 40 }), SESSION);
    expect(t.resizes).toEqual([[100, 40]]);
  });

  // The redraw waits for this frame on purpose: it is where the client reports the size it
  // actually settled at, so the repaint that follows is drawn at the right geometry.
  it("asks for the redraw on the first resize after a reattach, and only that one", () => {
    const { reattachPty, handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: null, buffer: "x", tmux: true });
    reattachPty(entry, s.ws as never, SESSION);
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 100, rows: 30 }), SESSION);
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 120, rows: 40 }), SESSION);
    expect(t.resizes).toEqual([
      [100, 30],
      [120, 40],
    ]);
    // The pid is the pty's own — it is what picks OUR tmux client out of a session that several
    // servers may have attached (#1099 review).
    expect(calls.filter((c) => c.startsWith("redraw:"))).toEqual([`redraw:${SESSION}:4242`]);
  });

  it("never asks for a redraw on a session that was not reattached", () => {
    // A fresh spawn's client gets the real screen from the live stream; a repaint would be noise.
    const { handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never, tmux: true });
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 100, rows: 30 }), SESSION);
    expect(calls.filter((c) => c.startsWith("redraw:"))).toEqual([]);
  });

  // Unlike the redraw, this runs on EVERY resize: a window can fall out of step with its client
  // long after the reattach, and only a resize frame tells us what the client thinks it is (#957).
  it("checks the tmux window size on every resize of a tmux session", () => {
    const { handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never, tmux: true });
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 100, rows: 30 }), SESSION);
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 120, rows: 40 }), SESSION);
    expect(calls.filter((c) => c.startsWith("sizeCheck:"))).toEqual([`sizeCheck:${SESSION}:100x30`, `sizeCheck:${SESSION}:120x40`]);
  });

  it("never checks the window size of a session that is not in tmux", () => {
    // No tmux, no window to disagree with — the pty IS the terminal.
    const { handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 100, rows: 30 }), SESSION);
    expect(calls.filter((c) => c.startsWith("sizeCheck:"))).toEqual([]);
  });

  it("ignores a resize outside the allowed bounds", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "resize", cols: 0, rows: 99999 }), SESSION);
    expect(t.resizes).toEqual([]);
  });

  // Input is the only thing that moves a pane in or out of copy-mode, so every input frame to a tmux
  // pane asks — and a pane with no tmux has no copy-mode to ask about (#2207).
  it("asks for the copy-mode state after input to a tmux pane, and only a tmux pane", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    handleClientFrame(entryWith({ ws: s.ws as never, tmux: true }), s.ws as never, frame({ type: "input", data: "k" }), SESSION);
    handleClientFrame(entryWith({ ws: s.ws as never }), s.ws as never, frame({ type: "input", data: "k" }), SESSION);
    expect(calls.filter((c) => c.startsWith("paneMode:"))).toEqual([`paneMode:${SESSION}`]);
  });

  it("does not ask after a frame whose input is not a string", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    handleClientFrame(entryWith({ ws: s.ws as never, tmux: true }), s.ws as never, frame({ type: "input", data: 42 }), SESSION);
    expect(calls).toEqual([]);
  });

  it("leaves copy-mode on request without writing to the pty", () => {
    const { handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    handleClientFrame(entryWith({ term: t.term as never, ws: s.ws as never, tmux: true }), s.ws as never, frame({ type: "exitCopyMode" }), SESSION);
    expect(calls).toEqual([`exitCopyMode:${SESSION}`]);
    expect(t.writes).toEqual([]);
  });

  // Sent when the page's cell-width table changes: xterm keeps cells it already parsed, so only a
  // tmux repaint redraws them with the new widths.
  describe("a redraw frame", () => {
    it("asks tmux to repaint this client", () => {
      const { handleClientFrame, calls } = setup();
      const t = fakeTerm();
      const s = fakeSocket();
      handleClientFrame(entryWith({ term: t.term as never, ws: s.ws as never, tmux: true }), s.ws as never, frame({ type: "redraw" }), SESSION);
      expect(calls).toEqual([`redraw:${SESSION}:${t.term.pid}`]);
      expect(t.writes).toEqual([]);
    });

    it("does nothing for a session with no tmux", () => {
      const { handleClientFrame, calls } = setup();
      const s = fakeSocket();
      handleClientFrame(entryWith({ ws: s.ws as never, tmux: false }), s.ws as never, frame({ type: "redraw" }), SESSION);
      expect(calls).toEqual([]);
    });

    it("is capped per socket, and the cap starts again on a reattach", () => {
      const { handleClientFrame, reattachPty, calls } = setup();
      const t = fakeTerm();
      const first = fakeSocket();
      const entry = entryWith({ term: t.term as never, ws: first.ws as never, tmux: true });
      Array.from({ length: 20 }).forEach(() => handleClientFrame(entry, first.ws as never, frame({ type: "redraw" }), SESSION));
      const redraws = () => calls.filter((call) => call.startsWith("redraw:")).length;
      expect(redraws()).toBe(8);
      const second = fakeSocket();
      reattachPty(entry, second.ws as never, SESSION);
      const afterReattach = redraws();
      handleClientFrame(entry, second.ws as never, frame({ type: "redraw" }), SESSION);
      expect(redraws()).toBe(afterReattach + 1);
    });
  });

  // Keys typed straight after the button reach tmux behind the cancel, never ahead of it — otherwise
  // copy-mode eats them. The dep being synchronous is what makes this order the order tmux sees.
  it("finishes leaving copy-mode before writing the input that follows it", () => {
    const order: string[] = [];
    const handlers = createConnectionHandlers({
      outputBufferLimit: OUTPUT_BUFFER_LIMIT,
      cancelReap: () => {},
      reap: () => {},
      setWaiting: () => {},
      raiseDialog: () => {},
      armReapForDetached: () => {},
      terminalModesOf: () => [],
      redrawTerminal: () => {},
      checkTerminalSize: () => {},
      recheckTerminalSize: () => {},
      cancelTerminalSizeCheck: () => {},
      checkPaneMode: () => {},
      exitCopyMode: () => {
        order.push("exit");
      },
    });
    const s = fakeSocket();
    const term = { pid: 1, write: (d: string) => order.push(`write:${d}`), resize: () => {} };
    const entry = entryWith({ term: term as never, ws: s.ws as never, tmux: true });
    handlers.handleClientFrame(entry, s.ws as never, frame({ type: "exitCopyMode" }), SESSION);
    handlers.handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "hi" }), SESSION);
    expect(order).toEqual(["exit", "write:hi"]);
  });

  it("ignores exitCopyMode for a session with no tmux, and from a superseded socket", () => {
    const { handleClientFrame, calls } = setup();
    const current = fakeSocket();
    const stale = fakeSocket();
    handleClientFrame(entryWith({ ws: current.ws as never }), current.ws as never, frame({ type: "exitCopyMode" }), SESSION);
    handleClientFrame(entryWith({ ws: current.ws as never, tmux: true }), stale.ws as never, frame({ type: "exitCopyMode" }), SESSION);
    expect(calls).toEqual([]);
  });

  it("reaps immediately on terminate rather than waiting out the grace window", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "terminate" }), SESSION);
    expect(calls).toEqual([`reap:${SESSION}`]);
  });

  it("marks an activated pane read, and only tracks the flag when deactivated", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never });

    handleClientFrame(entry, s.ws as never, frame({ type: "view", active: true }), SESSION);
    expect(entry.active).toBe(true);
    expect(calls).toEqual([`setWaiting:${SESSION}:false`]);

    handleClientFrame(entry, s.ws as never, frame({ type: "view", active: false }), SESSION);
    expect(entry.active).toBe(false);
    expect(calls).toHaveLength(1); // deactivating must not clear the attention flag
  });

  // The size check used to hang off resize frames alone, so a window that drifted — or one that
  // never got the frame that would have corrected it — had nothing to notice (#1178). Becoming the
  // viewed pane is the moment it matters, so it re-verifies there.
  it("re-verifies a tmux pane's size when it becomes the viewed one", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, tmux: true });
    handleClientFrame(entry, s.ws as never, frame({ type: "view", active: true }), SESSION);
    expect(calls).toEqual([`setWaiting:${SESSION}:false`, `sizeRecheck:${SESSION}`, `paneMode:${SESSION}`]);
  });

  it("does not re-verify a size for a pane leaving view, or one with no tmux window", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    handleClientFrame(entryWith({ ws: s.ws as never, tmux: true }), s.ws as never, frame({ type: "view", active: false }), SESSION);
    handleClientFrame(entryWith({ ws: s.ws as never }), s.ws as never, frame({ type: "view", active: true }), SESSION);
    expect(calls.filter((c) => c.startsWith("sizeRecheck:"))).toEqual([]);
  });

  // The roster's row menu (#2299). Unread carries its own event (done, never blocked, and no beep), and
  // neither direction touches `active`: the clear-on-view rule is what later clears it again.
  it("marks a session unread under its own event, and read without naming an event", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, active: true });
    handleClientFrame(entry, s.ws as never, frame({ type: "attention", waiting: true }), SESSION);
    handleClientFrame(entry, s.ws as never, frame({ type: "attention", waiting: false }), SESSION);
    expect(calls).toEqual([`setWaiting:${SESSION}:true:MarkedUnread`, `setWaiting:${SESSION}:false`]);
    expect(entry.active).toBe(true);
  });

  it("ignores an attention frame whose flag is not a boolean, or that a superseded socket sent", () => {
    const { handleClientFrame, calls } = setup();
    const live = fakeSocket();
    const stale = fakeSocket();
    const entry = entryWith({ ws: live.ws as never });
    handleClientFrame(entry, live.ws as never, frame({ type: "attention", waiting: "yes" }), SESSION);
    handleClientFrame(entry, live.ws as never, frame({ type: "attention" }), SESSION);
    handleClientFrame(entry, stale.ws as never, frame({ type: "attention", waiting: true }), SESSION);
    expect(calls).toEqual([]);
  });

  it("ignores a view frame whose active flag is not a boolean", () => {
    const { handleClientFrame, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, active: true });
    handleClientFrame(entry, s.ws as never, frame({ type: "view", active: "yes" }), SESSION);
    expect(entry.active).toBe(true);
    expect(calls).toEqual([]);
  });

  it("ignores frames from a socket a newer client has superseded", () => {
    // Two tabs on one session: the older socket must not drive the pty the newer one owns.
    const { handleClientFrame, calls } = setup();
    const t = fakeTerm();
    const current = fakeSocket();
    const stale = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: current.ws as never });
    handleClientFrame(entry, stale.ws as never, frame({ type: "input", data: "rm -rf /" }), SESSION);
    handleClientFrame(entry, stale.ws as never, frame({ type: "terminate" }), SESSION);
    expect(t.writes).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("never writes a non-JSON payload to the pty, and drops it silently", () => {
    // Silently matters: a client can send anything, so a malformed frame must not
    // reach the pty AND must not let that client flood the server log.
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const entry = entryWith({ term: t.term as never, ws: s.ws as never });
      handleClientFrame(entry, s.ws as never, "not json at all", SESSION);
      expect(t.writes).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("ignores an unknown frame type and a non-string input payload", () => {
    const { handleClientFrame } = setup();
    const t = fakeTerm();
    const s = fakeSocket();
    const entry = entryWith({ term: t.term as never, ws: s.ws as never });
    handleClientFrame(entry, s.ws as never, frame({ type: "whatever" }), SESSION);
    handleClientFrame(entry, s.ws as never, frame({ type: "input", data: { evil: true } }), SESSION);
    expect(t.writes).toEqual([]);
  });

  it("survives a pty that throws mid-write instead of crashing the server", () => {
    // A write racing the pty's exit throws; dropping the frame is the whole point.
    const { handleClientFrame } = setup();
    const s = fakeSocket();
    const entry = entryWith({
      ws: s.ws as never,
      term: {
        write: () => {
          throw new Error("EIO");
        },
      } as never,
    });
    expect(() => handleClientFrame(entry, s.ws as never, frame({ type: "input", data: "x" }), SESSION)).not.toThrow();
  });
});

// The Run menu's terminal has no session identity, so it accepts only input/resize —
// never terminate, which would reach for session machinery that isn't there.
describe("handleCommandFrame", () => {
  const frame = (o: unknown) => JSON.stringify(o);

  it("writes input and applies a valid resize", () => {
    const t = fakeTerm();
    handleCommandFrame(t.term as never, frame({ type: "input", data: "echo hi\r" }));
    handleCommandFrame(t.term as never, frame({ type: "resize", cols: 80, rows: 24 }));
    expect(t.writes).toEqual(["echo hi\r"]);
    expect(t.resizes).toEqual([[80, 24]]);
  });

  it("ignores terminate and view — this terminal has no session to act on", () => {
    const t = fakeTerm();
    handleCommandFrame(t.term as never, frame({ type: "terminate" }));
    handleCommandFrame(t.term as never, frame({ type: "view", active: true }));
    expect(t.writes).toEqual([]);
    expect(t.resizes).toEqual([]);
  });

  it("drops malformed JSON silently, and ignores out-of-bounds resizes", () => {
    const t = fakeTerm();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      handleCommandFrame(t.term as never, "{{{");
      expect(warn).not.toHaveBeenCalled();
      handleCommandFrame(t.term as never, frame({ type: "resize", cols: 9999, rows: 24 }));
      expect(t.writes).toEqual([]);
      expect(t.resizes).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it("survives a pty that throws", () => {
    const term = {
      write: () => {
        throw new Error("EIO");
      },
    };
    expect(() => handleCommandFrame(term as never, frame({ type: "input", data: "x" }))).not.toThrow();
  });
});

describe("reattachPty", () => {
  it("cancels the pending reap and swaps in the new socket", () => {
    const { reattachPty, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: null });
    reattachPty(entry, s.ws as never, SESSION);
    expect(calls).toEqual([`cancelReap:${SESSION}`]);
    expect(entry.ws).toBe(s.ws);
  });

  it("replays the buffered tail so the reattached view has context", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: null, buffer: "previous output" });
    reattachPty(entry, s.ws as never, SESSION);
    expect(s.parsed()).toEqual([{ type: "output", data: "previous output" }]);
  });

  it("cuts a buffer that ran past the limit back to it before replaying", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    // The append leaves the buffer up to TAIL_SLACK over the limit (PtyEntry.buffer); the
    // replay is where that overrun is paid off, so the browser sees what it always did.
    reattachPty(entryWith({ ws: null, buffer: "x".repeat(OUTPUT_BUFFER_LIMIT + 5000) }), s.ws as never, SESSION);
    expect(s.parsed()[0].data).toHaveLength(OUTPUT_BUFFER_LIMIT);
  });

  it("drops the queued output batch — the replay it just sent already contains it", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    const discarded: string[] = [];
    const entry = entryWith({
      ws: null,
      buffer: "previous output",
      output: { push: () => undefined, flush: () => discarded.push("flush"), discard: () => discarded.push("discard") },
    });
    reattachPty(entry, s.ws as never, SESSION);
    expect(discarded).toEqual(["discard"]);
  });

  it("strips terminal queries from the replay so xterm does not answer them as input", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: null, buffer: "before\x1b[c after" });
    reattachPty(entry, s.ws as never, SESSION);
    expect(s.parsed()[0].data).not.toContain("\x1b[c");
  });

  it("sends nothing when there is no buffered output and no modes to restore", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    reattachPty(entryWith({ ws: null, buffer: "" }), s.ws as never, SESSION);
    expect(s.sent).toEqual([]);
  });

  // #1073: `CSI ? 1049 h` is written once at pty offset 0 and has long fallen off the bounded
  // tail, so without this the browser restores into the NORMAL buffer and the wheel and click
  // synthesis (#737/#845) stay switched off for the rest of the session.
  it("re-establishes the pane's modes before replaying the tail", () => {
    const { reattachPty } = setup([1049, 1003, 1006]);
    const s = fakeSocket();
    const entry = entryWith({ ws: null, buffer: "previous output", tmux: true });
    reattachPty(entry, s.ws as never, SESSION);
    expect(s.parsed()).toEqual([{ type: "output", data: `\x1b[?1049h\x1b[?1003h\x1b[?1006h${"previous output"}` }]);
  });

  it("restores the modes even when the tail is empty", () => {
    // A session reattached right after a reset has nothing to replay and still owns the alt buffer.
    const { reattachPty } = setup([1049]);
    const s = fakeSocket();
    reattachPty(entryWith({ ws: null, buffer: "", tmux: true }), s.ws as never, SESSION);
    expect(s.parsed()).toEqual([{ type: "output", data: "\x1b[?1049h" }]);
  });

  // The new socket has been told nothing, so the state is asked for fresh — an unchanged "in" must
  // still reach it, or a reload hides the banner of a pane that is still eating keys (#2207).
  it("asks a tmux pane for its copy-mode state afresh on reattach", () => {
    const { reattachPty, calls } = setup();
    const s = fakeSocket();
    reattachPty(entryWith({ ws: null, tmux: true }), s.ws as never, SESSION);
    expect(calls.filter((c) => c.startsWith("paneMode:"))).toEqual([`paneMode:${SESSION}:fresh`]);
  });

  it("asks nothing of tmux for a session that isn't tmux-backed", () => {
    const { reattachPty, calls } = setup([1049]);
    const s = fakeSocket();
    reattachPty(entryWith({ ws: null, buffer: "sandboxed output" }), s.ws as never, SESSION);
    expect(calls).toEqual([`cancelReap:${SESSION}`]);
    expect(s.parsed()).toEqual([{ type: "output", data: "sandboxed output" }]);
  });

  it("restores tracked modes on a non-tmux reattach (#1972)", () => {
    // End-to-end: a non-tmux entry whose modeTracker has seen DECSET sequences gets the
    // mode prefix prepended to its replay, just as a tmux entry would via terminalModesOf.
    const { reattachPty, calls } = setup();
    const s = fakeSocket();
    const tracker = new TerminalModeTracker();
    tracker.scan("\x1b[?1049h\x1b[?1006h");
    const entry = entryWith({ ws: null, buffer: "app output", modeTracker: tracker });
    reattachPty(entry, s.ws as never, SESSION);
    // terminalModesOf must NOT be called — the tracker is the source.
    expect(calls).toEqual([`cancelReap:${SESSION}`]);
    const frames = s.parsed();
    expect(frames).toHaveLength(1);
    const data = frames[0].data as string;
    const outputIndex = data.indexOf("app output");
    expect(data.indexOf("\x1b[?1049h")).toBeLessThan(outputIndex);
    expect(data.indexOf("\x1b[?1006h")).toBeLessThan(outputIndex);
  });

  it("restores modes wired through wireBufferedOutput on non-tmux reattach (#1972 e2e)", () => {
    // Full path: wireBufferedOutput creates the tracker, PTY output feeds through it,
    // and reattachPty reads the tracked modes into the replay prefix.
    const { reattachPty, calls } = setup();
    let emit: ((data: string) => void) | undefined;
    const term = { pid: 9999, onData: (fn: (data: string) => void) => (emit = fn) };
    const entry = { term, ws: null, buffer: "", cwd: "/e2e", active: false, agent: "claude" } as unknown as PtyEntry;
    wireBufferedOutput(entry, OUTPUT_BUFFER_LIMIT);
    // Simulate PTY emitting DECSET sequences (as Claude Code does at startup).
    emit?.("\x1b[?1049h\x1b[?1006happ output");
    // Detach the relay socket so reattach replays from the buffer.
    entry.ws = null;
    const s = fakeSocket();
    reattachPty(entry, s.ws as never, SESSION);
    expect(calls).toEqual([`cancelReap:${SESSION}`]);
    const frames = s.parsed();
    expect(frames).toHaveLength(1);
    const data = frames[0].data as string;
    const outputIndex = data.indexOf("app output");
    expect(data.indexOf("\x1b[?1049h")).toBeLessThan(outputIndex);
    expect(data.indexOf("\x1b[?1006h")).toBeLessThan(outputIndex);
  });

  it("leaves a pane with nothing sticky set replaying exactly as before", () => {
    // A plain shell reports every flag off — restoring `?1049h` there would strand it in an
    // alternate buffer it never asked for, losing its scrollback.
    const { reattachPty } = setup([]);
    const s = fakeSocket();
    reattachPty(entryWith({ ws: null, buffer: "$ ls\n", tmux: true }), s.ws as never, SESSION);
    expect(s.parsed()).toEqual([{ type: "output", data: "$ ls\n" }]);
  });

  // The replay reconstructs only what changed inside its window, and the alternate buffer it now
  // lands in does not reflow — so the real screen has to be asked for rather than inferred.
  it("marks a tmux session for a redraw, and leaves a non-tmux one alone", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    const persistent = entryWith({ ws: null, buffer: "x", tmux: true });
    const sandboxed = entryWith({ ws: null, buffer: "x" });
    reattachPty(persistent, s.ws as never, SESSION);
    reattachPty(sandboxed, s.ws as never, SESSION);
    expect(persistent.redrawPending).toBe(true);
    expect(sandboxed.redrawPending).toBeUndefined();
  });

  it("does not query a socket that is already gone", () => {
    const { reattachPty, calls } = setup([1049]);
    const s = fakeSocket(CLOSED);
    reattachPty(entryWith({ ws: null, buffer: "x", tmux: true }), s.ws as never, SESSION);
    expect(calls).toEqual([`cancelReap:${SESSION}`]);
    expect(s.sent).toEqual([]);
  });

  it("tells a superseded socket it lost the session before closing it", () => {
    // Without the notice the kicked client auto-reconnects and the two tabs
    // ping-pong, each reattach kicking the other.
    const { reattachPty } = setup();
    const old = fakeSocket();
    const fresh = fakeSocket();
    const entry = entryWith({ ws: old.ws as never, buffer: "" });
    reattachPty(entry, fresh.ws as never, SESSION);
    expect(old.parsed()).toEqual([{ type: "superseded" }]);
    expect(old.closeCount()).toBe(1);
    expect(entry.ws).toBe(fresh.ws);
  });

  it("does not supersede the same socket reattaching to itself", () => {
    const { reattachPty } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, buffer: "" });
    reattachPty(entry, s.ws as never, SESSION);
    expect(s.parsed()).toEqual([]);
    expect(s.closeCount()).toBe(0);
  });

  it("leaves an already-closed previous socket alone", () => {
    const { reattachPty } = setup();
    const old = fakeSocket(CLOSED);
    const fresh = fakeSocket();
    reattachPty(entryWith({ ws: old.ws as never, buffer: "" }), fresh.ws as never, SESSION);
    expect(old.sent).toEqual([]);
    expect(old.closeCount()).toBe(0);
  });
});

describe("handleClientClose", () => {
  it("detaches the socket and arms the reap", () => {
    const { handleClientClose, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, active: true });
    handleClientClose(entry, s.ws as never, SESSION);
    expect(entry.ws).toBeNull();
    expect(calls).toEqual([`sizeCheckCancel:${SESSION}`, `armReap:${SESSION}`]);
  });

  it("drops a settling size check, which has nobody left to repair the screen for", () => {
    const { handleClientClose, calls } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, tmux: true });
    handleClientClose(entry, s.ws as never, SESSION);
    expect(calls).toContain(`sizeCheckCancel:${SESSION}`);
  });

  it("clears active, so an unclean disconnect cannot suppress the attention flag", () => {
    // A crashed tab never sends `view active:false`; without this the session would
    // stay "being viewed" until someone reconnects.
    const { handleClientClose } = setup();
    const s = fakeSocket();
    const entry = entryWith({ ws: s.ws as never, active: true });
    handleClientClose(entry, s.ws as never, SESSION);
    expect(entry.active).toBe(false);
  });

  it("ignores the close of a socket a newer client already replaced", () => {
    const { handleClientClose, calls } = setup();
    const current = fakeSocket();
    const stale = fakeSocket();
    const entry = entryWith({ ws: current.ws as never, active: true });
    handleClientClose(entry, stale.ws as never, SESSION);
    expect(entry.ws).toBe(current.ws); // the live socket must survive the old one's close
    expect(entry.active).toBe(true);
    expect(calls).toEqual([]);
  });
});
