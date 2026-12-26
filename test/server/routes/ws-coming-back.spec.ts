// @vitest-environment node
// A page that shows a session again waits while the server is about to start that session by itself (#4308).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";

const S = "5e55105e-0000-4000-8000-000000000001";
const OPENING = "09e91196-0000-4000-8000-000000000003";
const ptys = new Map<string, unknown>();
const state = { tmuxHas: false, isClosed: false };
vi.mock("../../../server/session/registry.js", () => ({ ptys }));
vi.mock("../../../server/infra/process/tmux.js", () => ({ tmuxHasSessionAsync: async () => state.tmuxHas }));
vi.mock("../../../server/routes/ws-psmux-reclaim.js", () => ({ onePerPsmuxSession: (_ws: unknown, _req: unknown, connect: () => Promise<void>) => connect() }));
vi.mock("../../../server/session/closed-sessions.js", () => ({
  closedSessionsHydrated: Promise.resolve(),
  isSessionClosed: () => state.isClosed,
  closesSoFar: () => 0,
  lastCloseOf: () => 0,
  closedSinceOpening: () => false,
}));

const { connectSession } = await import("../../../server/routes/ws-closed-session.js");
const { COMING_BACK_TEXT } = await import("../../../server/routes/ws-coming-back.js");
const { acceptTerminalConnection } = await import("../../../server/routes/ws-accept.js");
const { isComingBack, setComingBack } = await import("../../../server/session/coming-back.js");

const comesBack = vi.fn<(session: string) => Promise<boolean>>();
const socket = () => {
  const sent: string[] = [];
  const listeners = new Set<(raw: Buffer) => void>();
  return {
    ...{ sent, readyState: 1, OPEN: 1, send: (raw: string) => sent.push(raw), close: vi.fn() },
    on: vi.fn((event: string, listener: (raw: Buffer) => void) => (event === "message" ? listeners.add(listener) : listeners)),
    off: vi.fn((_event: string, listener: (raw: Buffer) => void) => listeners.delete(listener)),
    says: (frame: unknown) => listeners.forEach((listener) => listener(Buffer.from(JSON.stringify(frame)))),
  };
};
const arrive = (query: string) => {
  const ws = socket();
  const connect = vi.fn(() => Promise.resolve());
  const req = { url: `/ws?${query}` };
  const done = connectSession(ws as unknown as WebSocket, req, connect);
  const passedOn = () => {
    const passed: unknown[] = [];
    acceptTerminalConnection(ws as unknown as WebSocket, req).early.release((raw) => passed.push(JSON.parse(raw.toString())));
    return passed;
  };
  return { ws, connect, done, passedOn, frames: () => ws.sent.map((raw) => JSON.parse(raw)) };
};
const SHOWS_AGAIN = `session=${S}&continues=1`;
const NOTICE = { type: "output", data: COMING_BACK_TEXT };
const RESIZE = { type: "resize", cols: 90, rows: 30 };
const TYPED = { type: "input", data: "a" };
const waited = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  ptys.clear();
  Object.assign(state, { tmuxHas: false, isClosed: false });
  comesBack.mockReset().mockResolvedValue(true);
  setComingBack("test", comesBack);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("a page that shows a session again", () => {
  it.each([
    ["the server has started it", () => ptys.set(S, {})],
    ["it runs in tmux", () => (state.tmuxHas = true)],
    ["it will not be started any more", () => comesBack.mockResolvedValue(false)],
  ])("is told why it waits, and connects once %s", async (_what, happens) => {
    const { connect, done, frames } = arrive(SHOWS_AGAIN);
    await waited();
    expect(connect).not.toHaveBeenCalled();
    expect(frames()).toEqual([NOTICE]);
    happens();
    await done;
    expect(connect).toHaveBeenCalledTimes(1);
    expect(frames()).toEqual([NOTICE]);
  });

  it("is told that it is closed when that is what became of it", async () => {
    const { connect, done, frames } = arrive(SHOWS_AGAIN);
    await waited();
    state.isClosed = true;
    comesBack.mockResolvedValue(false);
    await done;
    expect(connect).not.toHaveBeenCalled();
    expect(frames()).toEqual([NOTICE, { type: "closed" }]);
  });

  it("passes on its size, and nothing that was typed while it waited", async () => {
    const { ws, done, passedOn } = arrive(SHOWS_AGAIN);
    await waited();
    [{ type: "input", data: "\u0003" }, RESIZE, { type: "view" }, "broken"].forEach(ws.says);
    ptys.set(S, {});
    await done;
    ws.says(TYPED);
    expect(passedOn()).toEqual([RESIZE, { type: "view" }, TYPED]);
  });

  it("starts nothing when it has gone meanwhile", async () => {
    const { ws, connect, done } = arrive(SHOWS_AGAIN);
    await waited();
    ws.readyState = 3;
    await done;
    expect(connect).not.toHaveBeenCalled();
    expect(ws.off).toHaveBeenCalled();
  });

  it.each([
    ["that runs", () => ptys.set(S, {})],
    ["that nobody starts", () => comesBack.mockResolvedValue(false)],
    ["of which that cannot be told", () => comesBack.mockRejectedValue(new Error("unreadable"))],
  ])("connects at once to one %s", async (_what, is) => {
    is();
    const { connect, done, frames } = arrive(SHOWS_AGAIN);
    await done;
    expect(connect).toHaveBeenCalledTimes(1);
    expect(frames()).toEqual([]);
  });
});

it.each([
  ["what the user opens", `session=${S}&opening=${OPENING}`],
  ["an older page", `session=${S}`],
  ["a new session", "continues=1"],
])("does not keep %s waiting", async (_what, query) => {
  const { connect, done, frames } = arrive(query);
  await done;
  expect(connect).toHaveBeenCalledTimes(1);
  expect(frames()).toEqual([]);
});

it("passes on what was typed when it did not have to wait", async () => {
  const { ws, done, passedOn } = arrive(`session=${S}`);
  ws.says(TYPED);
  await done;
  expect(passedOn()).toEqual([TYPED]);
});

it("waits when any of those who start sessions again says so, also when another cannot tell", async () => {
  comesBack.mockResolvedValue(false);
  expect(await isComingBack(S)).toBe(false);
  setComingBack("other", async () => true);
  expect(await isComingBack(S)).toBe(true);
  comesBack.mockRejectedValue(new Error("unreadable"));
  expect(await isComingBack(S)).toBe(true);
  setComingBack("other", async () => false);
  expect(await isComingBack(S)).toBe(false);
});
