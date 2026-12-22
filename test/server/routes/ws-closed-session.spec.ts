// @vitest-environment node
// A cell that connects for a session closed under it is told so, and nothing is resumed (#4216).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";

const S = "5e55105e-0000-4000-8000-000000000001";
const state = { closedAt: undefined as number | undefined, tmuxHas: false, hydrated: Promise.resolve() };
const ptys = new Map<string, unknown>();
vi.mock("../../../server/session/registry.js", () => ({ ptys }));
vi.mock("../../../server/infra/process/tmux.js", () => ({ tmuxHasSession: () => state.tmuxHas }));
vi.mock("../../../server/session/closed-sessions.js", () => ({
  get closedSessionsHydrated() {
    return state.hydrated;
  },
  sessionClosedAt: (id: string) => (id === S ? state.closedAt : undefined),
}));

const { unlessClosedWhileHeld } = await import("../../../server/routes/ws-closed-session.js");
const { acceptTerminalConnection } = await import("../../../server/routes/ws-accept.js");

const socket = () => {
  const sent: string[] = [];
  return { sent, readyState: 1, OPEN: 1, send: (raw: string) => sent.push(raw), close: vi.fn(), on: vi.fn(), off: vi.fn() };
};
const ask = async (query: string) => {
  const ws = socket();
  const connect = vi.fn(() => Promise.resolve());
  await unlessClosedWhileHeld(ws as unknown as WebSocket, { url: `/ws?${query}` }, connect);
  return { ws, connect, frames: ws.sent.map((raw) => JSON.parse(raw)) };
};
const HELD_LONG = `session=${S}&heldMs=60000`;

beforeEach(() => {
  ptys.clear();
  Object.assign(state, { closedAt: Date.now() - 1000, tmuxHas: false, hydrated: Promise.resolve() });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("unlessClosedWhileHeld", () => {
  it("tells a cell that held the session before the close, and connects nothing", async () => {
    const { ws, connect, frames } = await ask(HELD_LONG);
    expect(connect).not.toHaveBeenCalled();
    expect(frames).toEqual([{ type: "closed" }]);
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "a cell given the session after the close", query: `session=${S}&heldMs=10` },
    { name: "a page that does not say how long it held it", query: `session=${S}` },
    { name: "a time that cannot be read", query: `session=${S}&heldMs=long` },
    { name: "a new session", query: "heldMs=60000" },
    { name: "another session", query: "session=07e40000-0000-4000-8000-000000000002&heldMs=60000" },
  ])("connects $name", async ({ query }) => {
    const { connect, frames, ws } = await ask(query);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(frames).toEqual([]);
    expect(ws.close).not.toHaveBeenCalled();
  });

  // Whatever is remembered: a session that runs was opened again by a path that did not say so.
  it.each([
    { name: "with a live pty", run: () => ptys.set(S, {}) },
    { name: "in tmux alone", run: () => (state.tmuxHas = true) },
  ])("connects to a session that runs $name", async ({ run }) => {
    run();
    expect((await ask(HELD_LONG)).connect).toHaveBeenCalledTimes(1);
  });

  it("waits for the log of a server that is starting", async () => {
    let release: () => void = () => undefined;
    state.hydrated = new Promise<void>((resolve) => (release = resolve));
    state.closedAt = undefined;
    const asked = ask(HELD_LONG);
    await new Promise((resolve) => setImmediate(resolve));
    state.closedAt = Date.now() - 1000;
    release();
    expect((await asked).frames).toEqual([{ type: "closed" }]);
  });

  it("buffers what the cell sends while it waits, for the connection that follows", async () => {
    const ws = socket();
    const request = { url: `/ws?session=${S}&heldMs=10` };
    await unlessClosedWhileHeld(ws as unknown as WebSocket, request, async () => {
      acceptTerminalConnection(ws, request);
    });
    expect(ws.on).toHaveBeenCalledTimes(1);
  });
});
