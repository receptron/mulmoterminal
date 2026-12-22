// What a slot says about how long it has held its session, and what it does when the server answers that the session was
// closed under it (#4216).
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
const heldMs = (): string | null => new URL(lastSocket().url).searchParams.get("heldMs");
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

  it("says how long its cell has held the session, and goes on counting when it reconnects", () => {
    const ws = attach({ heldSince: START - 5000 });
    expect(heldMs()).toBe("5000");
    reconnect(ws);
    expect(Number(heldMs())).toBeGreaterThan(5000);
  });

  it("has held a session it is only now given for no time", () => {
    attach();
    expect(heldMs()).toBe("0");
  });

  it("says nothing negative when the clock was set back", () => {
    attach({ heldSince: START + 5000 });
    expect(heldMs()).toBe("0");
  });

  it("counts from the server's first answer for a session that began here", () => {
    const ws = attach({ sessionId: null });
    expect(heldMs()).toBeNull();
    vi.advanceTimersByTime(500_000);
    ws.onmessage?.(frame({ type: "session", id: S }));
    vi.advanceTimersByTime(100_000);
    ws.onmessage?.(frame({ type: "session", id: S }));
    reconnect(ws);
    expect(Number(heldMs())).toBeGreaterThanOrEqual(100_000);
    expect(Number(heldMs())).toBeLessThan(200_000);
  });

  // The user asks for it again: a resume, a restart, a Relaunch.
  it("starts over when it is pointed at a session, the same one included", () => {
    attach({ heldSince: START - 5000 });
    conn.retarget(KEY, target({ heldSince: START - 5000 }));
    expect(heldMs()).toBe("0");
  });

  it("takes the cell's time along when a view asks for another session", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    attach({ heldSince: START - 5000 });
    attach({ sessionId: OTHER, heldSince: START - 300 });
    expect(heldMs()).toBe("300");
  });

  it("names its slot once when the server says the session was closed, and does not connect again", () => {
    const onExit = vi.fn();
    const ws = attach({ heldSince: START - 5000 }, { onExit });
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
