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
    const answered = (closes?: number) => {
      const host = document.createElement("div");
      conn.attach(KEY, target({ opened: true }), {}, host);
      if (closes !== undefined) lastSocket().onmessage?.(frame({ type: "session", id: S, closes }));
      conn.detach(KEY, host);
    };

    it("is newer than any close while the server has not answered its opening", () => {
      answered();
      expect([undefined, 1, 99].map((close) => conn.openedSinceClose(KEY, close))).toEqual([true, true, true]);
    });

    it("is newer than the closes the server had made when it answered, and than no other", () => {
      answered(5);
      expect([undefined, 4, 5, 6].map((close) => conn.openedSinceClose(KEY, close))).toEqual([false, true, true, false]);
    });

    it("is newer than none that a server without numbers names, nor when there is no slot", () => {
      attach({ opened: true }).onmessage?.(frame({ type: "session", id: S }));
      expect(conn.openedSinceClose(KEY, 1)).toBe(false);
      conn.release(KEY);
      expect(conn.openedSinceClose(KEY, 1)).toBe(false);
    });

    // The page tells its cell the id it asked for at once; the server has said nothing yet.
    it("is still being opened after the view was told its session", () => {
      const onSession = vi.fn();
      attach({ opened: true }, { onSession });
      expect(onSession).toHaveBeenCalledWith(S);
      expect(conn.openedSinceClose(KEY, 99)).toBe(true);
    });

    it("forgets what it saw when it is pointed at a session again", () => {
      attach().onmessage?.(frame({ type: "session", id: S, closes: 5 }));
      conn.retarget(KEY, target());
      lastSocket().onmessage?.(frame({ type: "session", id: S }));
      expect(conn.openedSinceClose(KEY, 5)).toBe(false);
    });
  });
});
