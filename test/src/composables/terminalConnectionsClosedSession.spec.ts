// When a slot says that it goes on with its session, and what it does when the server answers that the session was
// closed (#4216).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

import * as conn from "../../../src/composables/useTerminalConnections";
import { onSlotClosed } from "../../../src/composables/closedSlots";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-closed";
const S = "11111111-2222-4333-8444-555555555555";
const OTHER = "22222222-2222-4333-8444-555555555555";
const START = 1_000_000;
const target = (over: Partial<conn.ConnTarget> = {}): conn.ConnTarget => ({
  sessionId: S,
  cwd: "/w",
  devTerminal: false,
  command: null,
  launcher: null,
  ...over,
});
const frame = (data: Record<string, unknown>) => ({ data: JSON.stringify(data) });
const lastSocket = (): FakeWebSocket => {
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("no socket created");
  return ws;
};
const goesOn = (): boolean => new URL(lastSocket().url).searchParams.get("continues") === "1";
const opening = (): string | null => new URL(lastSocket().url).searchParams.get("opening");
const attach = (over: Partial<conn.ConnTarget> = {}, handlers: Parameters<typeof conn.attach>[2] = {}): FakeWebSocket => {
  conn.attach(KEY, target(over), handlers, document.createElement("div"));
  return lastSocket();
};
/** The socket drops and the slot connects again. */
const reconnect = (ws: FakeWebSocket): FakeWebSocket => {
  ws.onclose?.();
  vi.advanceTimersByTime(60_000);
  const next = lastSocket();
  expect(next).not.toBe(ws);
  return next;
};

describe("a slot whose session may have been closed", () => {
  const closed: string[] = [];
  let off: () => void;
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    FakeWebSocket.instances.length = 0;
    vi.stubGlobal("WebSocket", FakeWebSocket);
    closed.length = 0;
    off = onSlotClosed((key) => closed.push(key));
  });
  afterEach(() => {
    off();
    conn.release(KEY);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("goes on with the session its cell had, and when it reconnects", () => {
    const ws = attach();
    expect(goesOn()).toBe(true);
    reconnect(ws);
    expect(goesOn()).toBe(true);
  });

  // A retry is the same opening, so the server can set a close against it.
  it("opens the session the user asked for under one name, and goes on with it once the server answered", () => {
    const first = attach({ opened: true });
    const name = opening();
    expect([goesOn(), name]).toEqual([false, expect.stringMatching(/^[0-9a-f-]{36}$/)]);
    const second = reconnect(first);
    expect([goesOn(), opening()]).toEqual([false, name]);
    second.onmessage?.(frame({ type: "session", id: S }));
    reconnect(second);
    expect([goesOn(), opening()]).toEqual([true, null]);
  });

  it("goes on with a session that began here", () => {
    const ws = attach({ sessionId: null });
    expect(goesOn()).toBe(false);
    ws.onmessage?.(frame({ type: "session", id: S }));
    reconnect(ws);
    expect(goesOn()).toBe(true);
  });

  // The user asks for it again: a resume, a restart, a Relaunch.
  it("opens it anew when it is pointed at a session, the same one included", () => {
    attach();
    conn.retarget(KEY, target());
    const name = opening();
    expect([goesOn(), typeof name]).toEqual([false, "string"]);
    conn.retarget(KEY, target());
    expect(opening()).not.toBe(name);
  });

  it.each([true, false])("takes what the cell says when a view asks for another session (opened: %s)", (opened) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    attach({ opened: !opened });
    attach({ sessionId: OTHER, opened });
    expect(goesOn()).toBe(!opened);
  });

  it("names its slot once when the server says the session was closed, and does not connect again", () => {
    const onExit = vi.fn();
    const ws = attach({}, { onExit });
    ws.onmessage?.(frame({ type: "closed" }));
    ws.onclose?.();
    vi.advanceTimersByTime(60_000);
    expect(closed).toEqual([KEY]);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(conn.connView.get(KEY)?.status).toBe("disconnected");
  });

  // A cell on another page has no view, and reconnects all the same.
  it("names its slot with no view attached", () => {
    const host = document.createElement("div");
    conn.attach(KEY, target(), {}, host);
    conn.detach(KEY, host);
    lastSocket().onmessage?.(frame({ type: "closed" }));
    expect(closed).toEqual([KEY]);
  });

  it.each(["exit", "superseded", "error"])("does not take %s for a closed session", (type) => {
    attach().onmessage?.(frame({ type }));
    expect(closed).toEqual([]);
  });

  // The notice of a close comes by another way than the terminal's frames, and can be late.
  describe("against a close", () => {
    const at = (count: number, server = "a") => ({ server, count });
    const outlives = (...closes: Parameters<typeof conn.outlivesClose>[1][]) => closes.map((close) => conn.outlivesClose(KEY, close));
    const attachAndLeave = (over: Partial<conn.ConnTarget> = {}): FakeWebSocket => {
      const host = document.createElement("div");
      conn.attach(KEY, target(over), {}, host);
      conn.detach(KEY, host);
      return lastSocket();
    };
    const answer = (ws: FakeWebSocket, closes?: unknown, id = S) => ws.onmessage?.(frame({ type: "session", id, closes }));

    it("outlives any close while the server has not answered its opening", () => {
      attachAndLeave({ opened: true });
      expect(outlives(undefined, at(1), at(99))).toEqual([true, true, true]);
    });

    it("outlives the closes the server had made when it answered, and no other", () => {
      answer(attachAndLeave({ opened: true }), at(5));
      expect(outlives(undefined, at(4), at(5), at(6))).toEqual([false, true, true, false]);
    });

    // The count starts again with the server.
    it("does not outlive a close of another server, whatever its count", () => {
      answer(attachAndLeave({ opened: true }), at(5));
      expect(outlives(at(1, "b"), at(9, "b"))).toEqual([false, false]);
    });

    it("outlives none that a server without marks names, nor when there is no slot", () => {
      answer(attachAndLeave({ opened: true }));
      expect(outlives(at(1))).toEqual([false]);
      conn.release(KEY);
      expect(outlives(at(1))).toEqual([false]);
    });

    // The notice overtakes the answer, which alone says which of the two came last.
    it.each([
      [6, 5, [KEY]],
      [5, 5, []],
      [4, 5, []],
    ])("settles a close %i heard of before the answer that saw %i", (close, seen, expected) => {
      const ws = attachAndLeave({ opened: true });
      expect(outlives(at(close))).toEqual([true]);
      expect(closed).toEqual([]);
      answer(ws, at(seen));
      expect(closed).toEqual(expected);
      answer(ws, at(seen));
      expect(closed).toEqual(expected);
    });

    it("keeps a close heard of through a retry, and not once pointed at a session again", () => {
      const ws = attachAndLeave({ opened: true });
      outlives(at(6));
      answer(reconnect(ws), at(5));
      expect(closed).toEqual([KEY]);
      conn.retarget(KEY, target());
      outlives(at(8));
      conn.retarget(KEY, target());
      answer(lastSocket(), at(7));
      expect(closed).toEqual([KEY]);
    });

    it("does not hold a close against another session the server answered with", () => {
      const ws = attachAndLeave({ opened: true });
      outlives(at(6));
      answer(ws, at(5), OTHER);
      expect(closed).toEqual([]);
      expect(outlives(at(7))).toEqual([true]);
    });

    it("stops being opened once the server refused it", () => {
      attachAndLeave({ opened: true }).onmessage?.(frame({ type: "error", message: "no" }));
      expect(outlives(at(1))).toEqual([false]);
    });

    // The page tells its cell the id it asked for at once; the server has said nothing yet.
    it("is still being opened after the view was told its session", () => {
      const onSession = vi.fn();
      attach({ opened: true }, { onSession });
      expect(onSession).toHaveBeenCalledWith(S);
      expect(outlives(at(99))).toEqual([true]);
    });

    it("forgets what it saw when it is pointed at a session again", () => {
      answer(attach(), at(5));
      conn.retarget(KEY, target());
      answer(lastSocket());
      expect(outlives(at(5))).toEqual([false]);
    });
  });

  // A Relaunch of a shell gets another id, and its cell can be paged away when the server names it.
  describe("answered with another session while no view is there", () => {
    const relaunched = (): FakeWebSocket => {
      const host = document.createElement("div");
      conn.attach(KEY, target(), {}, host);
      conn.retarget(KEY, target());
      conn.detach(KEY, host);
      const ws = lastSocket();
      ws.onmessage?.(frame({ type: "session", id: OTHER }));
      return ws;
    };

    it("tells the view that comes back asking for the first one, and stays on it", () => {
      const ws = relaunched();
      const onSession = vi.fn();
      expect(attach({}, { onSession })).toBe(ws);
      expect(onSession.mock.calls).toEqual([[OTHER]]);
    });

    it("stays on it for a view asking for that one, too", () => {
      const ws = relaunched();
      expect(attach({ sessionId: OTHER })).toBe(ws);
    });

    it("connects anew for the first one when its own view was told", () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const ws = attach({}, { onSession: vi.fn() });
      ws.onmessage?.(frame({ type: "session", id: OTHER }));
      expect(attach()).not.toBe(ws);
    });

    it("does so after a reconnect in between", () => {
      const ws = reconnect(relaunched());
      ws.onmessage?.(frame({ type: "session", id: OTHER }));
      expect(attach()).toBe(ws);
    });

    it.each([{ sessionId: "33333333-2222-4333-8444-555555555555" }, { opened: true }])("connects anew for a view asking for something else: %j", (over) => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const ws = relaunched();
      expect(attach(over)).not.toBe(ws);
    });

    it("connects anew for a view asking for the first one after another view was told", () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const ws = relaunched();
      attach();
      expect(attach()).not.toBe(ws);
    });
  });
});
