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

  // Until the server has answered: a connection that dropped before has not opened it yet.
  it("opens the session the user asked for, and goes on with it once the server answered", () => {
    const first = attach({ opened: true });
    expect(goesOn()).toBe(false);
    const second = reconnect(first);
    expect(goesOn()).toBe(false);
    second.onmessage?.(frame({ type: "session", id: S }));
    reconnect(second);
    expect(goesOn()).toBe(true);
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
    expect(goesOn()).toBe(false);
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
});
