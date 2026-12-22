// @vitest-environment node
// A cell that connects for a session closed under it is told so, and nothing is resumed (#4216).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import type { EarlyFrames } from "../../../server/session/pty/early-frames.js";

const S = "5e55105e-0000-4000-8000-000000000001";
const state = { closed: false, closes: 0, tmuxHas: false, hydrated: Promise.resolve() };
const ptys = new Map<string, unknown>();
vi.mock("../../../server/session/registry.js", () => ({ ptys }));
vi.mock("../../../server/infra/process/tmux.js", () => ({ tmuxHasSession: () => state.tmuxHas }));
vi.mock("../../../server/session/closed-sessions.js", () => ({
  get closedSessionsHydrated() {
    return state.hydrated;
  },
  isSessionClosed: (id: string) => id === S && state.closed,
  closesOf: (id: string) => (id === S ? state.closes : 0),
}));

const { closedWhilePreparing, unlessClosed } = await import("../../../server/routes/ws-closed-session.js");
const { acceptTerminalConnection } = await import("../../../server/routes/ws-accept.js");

const socket = () => {
  const sent: string[] = [];
  return { sent, readyState: 1, OPEN: 1, send: (raw: string) => sent.push(raw), close: vi.fn(), on: vi.fn(), off: vi.fn() };
};
const ask = async (query: string) => {
  const ws = socket();
  const connect = vi.fn(() => Promise.resolve());
  await unlessClosed(ws as unknown as WebSocket, { url: `/ws?${query}` }, connect);
  return { ws, connect, frames: ws.sent.map((raw) => JSON.parse(raw)) };
};
const GOES_ON = `session=${S}&continues=1`;

beforeEach(() => {
  ptys.clear();
  Object.assign(state, { closed: true, closes: 0, tmuxHas: false, hydrated: Promise.resolve() });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("unlessClosed", () => {
  it("tells a cell that goes on with the session, and connects nothing", async () => {
    const { ws, connect, frames } = await ask(GOES_ON);
    expect(connect).not.toHaveBeenCalled();
    expect(frames).toEqual([{ type: "closed" }]);
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "a cell the user opens the session in, and an older page", query: `session=${S}` },
    { name: "a page that says anything else", query: `session=${S}&continues=0` },
    { name: "a new session", query: "continues=1" },
    { name: "another session", query: "session=07e40000-0000-4000-8000-000000000002&continues=1" },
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
    expect((await ask(GOES_ON)).connect).toHaveBeenCalledTimes(1);
  });

  it("waits for the log of a server that is starting", async () => {
    let release: () => void = () => undefined;
    state.hydrated = new Promise<void>((resolve) => (release = resolve));
    state.closed = false;
    const asked = ask(GOES_ON);
    await new Promise((resolve) => setImmediate(resolve));
    state.closed = true;
    release();
    expect((await asked).frames).toEqual([{ type: "closed" }]);
  });

  it("buffers what the cell sends while it waits, for the connection that follows", async () => {
    const ws = socket();
    const request = { url: `/ws?session=${S}&continues=1` };
    state.closed = false;
    await unlessClosed(ws as unknown as WebSocket, request, async () => {
      acceptTerminalConnection(ws, request);
    });
    expect(ws.on).toHaveBeenCalledTimes(1);
  });
});

describe("closedWhilePreparing", () => {
  const prepared = async (query: string, meanwhile: () => void) => {
    const ws = socket();
    const early = { discard: vi.fn() } as unknown as EarlyFrames;
    const answers: boolean[] = [];
    await unlessClosed(ws as unknown as WebSocket, { url: `/ws?${query}` }, async () => {
      meanwhile();
      answers.push(closedWhilePreparing(ws as unknown as WebSocket, early));
    });
    return { answers, early, frames: ws.sent.map((raw) => JSON.parse(raw)), ws };
  };
  beforeEach(() => (state.closed = false));

  // The one the user opens as well: the close is newer than that.
  it.each([GOES_ON, `session=${S}`])("tells a connection for %s when the session is closed meanwhile", async (query) => {
    const { answers, early, frames, ws } = await prepared(query, () => (state.closes += 1));
    expect(answers).toEqual([true]);
    expect(frames).toEqual([{ type: "closed" }]);
    expect(early.discard).toHaveBeenCalledTimes(1);
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "when nothing was closed", query: GOES_ON, meanwhile: () => undefined },
    { name: "for a new session", query: "", meanwhile: () => (state.closes += 1) },
  ])("says nothing $name", async ({ query, meanwhile }) => {
    const { answers, frames } = await prepared(query, meanwhile);
    expect(answers).toEqual([false]);
    expect(frames).toEqual([]);
  });

  it("says nothing on a socket that was never asked about", () => {
    expect(closedWhilePreparing(socket() as unknown as WebSocket, { discard: vi.fn() } as unknown as EarlyFrames)).toBe(false);
  });
});
