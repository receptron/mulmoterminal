// @vitest-environment node
// A cell that connects for a session closed under it is told so, and nothing is resumed (#4216).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import type { EarlyFrames } from "../../../server/session/pty/early-frames.js";

const S = "5e55105e-0000-4000-8000-000000000001";
const OTHER = "07e40000-0000-4000-8000-000000000002";
const OPENING = "09e91196-0000-4000-8000-000000000003";
const state = { closed: false, closedSinceOpening: false, closes: {} as Record<string, number>, tmuxHas: false, hydrated: Promise.resolve() };
const ptys = new Map<string, unknown>();
const probe = vi.fn();
const forgotten: string[] = [];
const standIns: string[][] = [];
vi.mock("../../../server/session/registry.js", () => ({ ptys }));
vi.mock("../../../server/infra/process/tmux.js", () => ({
  tmuxHasSessionAsync: () => {
    probe();
    return Promise.resolve(state.tmuxHas);
  },
}));
vi.mock("../../../server/routes/ws-psmux-reclaim.js", () => ({ onePerPsmuxSession: vi.fn() }));
vi.mock("../../../server/session/closed-sessions.js", () => ({
  get closedSessionsHydrated() {
    return state.hydrated;
  },
  isSessionClosed: (id: string) => id === S && state.closed,
  forgetSessionClosed: (id: string) => forgotten.push(id),
  rememberStandIn: (id: string, requested: string) => standIns.push([id, requested]),
  closesSoFar: () => Math.max(0, ...Object.values(state.closes)),
  lastCloseOf: (id: string) => state.closes[id] ?? 0,
  closedSinceOpening: (id: string, opening: string) => id === S && opening === OPENING && state.closedSinceOpening,
}));

const { closedBeforeTold, closedWhilePreparing, unlessClosed } = await import("../../../server/routes/ws-closed-session.js");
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
  forgotten.length = 0;
  standIns.length = 0;
  probe.mockReset();
  Object.assign(state, { closed: true, closedSinceOpening: false, closes: { [OTHER]: 1 }, tmuxHas: false, hydrated: Promise.resolve() });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("unlessClosed", () => {
  it("tells a cell that goes on with the session, and connects nothing", async () => {
    const { ws, connect, frames } = await ask(GOES_ON);
    expect(connect).not.toHaveBeenCalled();
    expect(frames).toEqual([{ type: "closed" }]);
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it("tells a retry of an opening the session was closed after", async () => {
    state.closedSinceOpening = true;
    expect((await ask(`session=${S}&opening=${OPENING}`)).frames).toEqual([{ type: "closed" }]);
  });

  it("connects when the session is opened again while tmux is asked", async () => {
    probe.mockImplementation(() => (state.closed = false));
    expect((await ask(GOES_ON)).connect).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("asks tmux nothing about a session that is not closed", async () => {
    state.closed = false;
    expect((await ask(GOES_ON)).connect).toHaveBeenCalledTimes(1);
    expect(probe).not.toHaveBeenCalled();
  });

  it("takes an opening without a proper name for an older page's, and remembers nothing of it", async () => {
    state.closedSinceOpening = true;
    expect((await ask(`session=${S}&opening=x`)).connect).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "a cell the user opens the session in", query: `session=${S}&opening=${OPENING}` },
    { name: "an older page", query: `session=${S}` },
    { name: "a page that says anything else", query: `session=${S}&continues=0` },
    { name: "a new session", query: "continues=1" },
    { name: "another session", query: `session=${OTHER}&continues=1` },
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
  const close = (id: string) => () => (state.closes = { ...state.closes, [id]: 2 });
  const prepared = async (query: string, meanwhile: () => void, started = S) => {
    const ws = socket();
    const early = { discard: vi.fn() } as unknown as EarlyFrames;
    const answers: boolean[] = [];
    await unlessClosed(ws as unknown as WebSocket, { url: `/ws?${query}` }, async () => {
      meanwhile();
      answers.push(closedWhilePreparing(ws as unknown as WebSocket, started, early));
    });
    return { answers, early, frames: ws.sent.map((raw) => JSON.parse(raw)), ws };
  };
  beforeEach(() => (state.closed = false));

  // The one the user opens as well: the close is newer than that.
  it.each([GOES_ON, `session=${S}&opening=${OPENING}`])("tells a connection for %s when the session is closed meanwhile", async (query) => {
    const { answers, early, frames, ws } = await prepared(query, close(S));
    expect(answers).toEqual([true]);
    expect(frames).toEqual([{ type: "closed" }]);
    expect(early.discard).toHaveBeenCalledTimes(1);
    expect(ws.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "when nothing was closed", query: GOES_ON, meanwhile: () => undefined },
    { name: "for the close of another session", query: GOES_ON, meanwhile: close(OTHER) },
    { name: "to an older page", query: `session=${S}`, meanwhile: close(S) },
    { name: "to one whose opening has no proper name", query: `session=${S}&opening=x`, meanwhile: close(S) },
  ])("says nothing $name", async ({ query, meanwhile }) => {
    const { answers, frames } = await prepared(query, meanwhile);
    expect(answers).toEqual([false]);
    expect(frames).toEqual([]);
  });

  // Asked for one session and about to start another, or a new one: the close of either counts.
  it.each([
    { name: "the one asked for", query: GOES_ON, closed: S },
    { name: "the one it resolved to", query: GOES_ON, closed: OTHER },
    { name: "a new one", query: "", closed: OTHER },
  ])("counts the close of $name", async ({ query, closed }) => {
    expect((await prepared(query, close(closed), OTHER)).answers).toEqual([true]);
  });

  it("says nothing on a socket that was never asked about", () => {
    expect(closedWhilePreparing(socket() as unknown as WebSocket, S, { discard: vi.fn() } as unknown as EarlyFrames)).toBe(false);
  });
});

describe("closedBeforeTold", () => {
  const OPENS = `session=${S}&opening=${OPENING}`;
  const admitted = async (query: string, sessionId: string, { meanwhile = () => {}, readyState = 1 }: { meanwhile?: () => void; readyState?: number } = {}) => {
    const ws = Object.assign(socket(), { readyState });
    const answers: boolean[] = [];
    state.closed = false;
    await unlessClosed(ws as unknown as WebSocket, { url: `/ws?${query}` }, async () => {
      meanwhile();
      answers.push(closedBeforeTold(ws as unknown as WebSocket, sessionId, { discard: vi.fn() } as unknown as EarlyFrames));
    });
    return { answers, forgotten, standIns, frames: ws.sent.map((raw) => JSON.parse(raw)) };
  };
  const NOTHING = { answers: [false], forgotten: [], standIns: [], frames: [] };

  it("takes back the close of what the user opens", async () => {
    expect(await admitted(OPENS, S)).toEqual({ ...NOTHING, forgotten: [S] });
  });

  // A Relaunch gets a new session: another page's cell on the old one must not start it once more.
  it("leaves the one asked for closed when another is started for it, and ties that to it", async () => {
    expect(await admitted(OPENS, OTHER)).toEqual({ ...NOTHING, forgotten: [OTHER], standIns: [[OTHER, S]] });
    expect(await admitted(GOES_ON, OTHER)).toMatchObject({
      answers: [false],
      standIns: [
        [OTHER, S],
        [OTHER, S],
      ],
    });
  });

  it("changes nothing when the page has gone and hears nothing", async () => {
    expect(await admitted(OPENS, OTHER, { readyState: 3 })).toEqual(NOTHING);
  });

  it.each([OPENS, GOES_ON])("tells of a close of the one asked for before the page hears of another, for %s", async (query) => {
    const told = await admitted(query, OTHER, { meanwhile: () => (state.closes = { ...state.closes, [S]: 2 }) });
    expect(told).toEqual({ ...NOTHING, answers: [true], frames: [{ type: "closed" }] });
  });

  it.each([GOES_ON, `session=${S}`, ""])("changes nothing for the session itself with %s", async (query) => {
    expect(await admitted(query, S)).toEqual(NOTHING);
  });

  it("changes nothing for one that runs", async () => {
    ptys.set(OTHER, {});
    expect(await admitted(OPENS, OTHER, { meanwhile: () => (state.closes = { ...state.closes, [S]: 2 }) })).toEqual(NOTHING);
  });

  it("changes nothing on a socket that was never asked about", () => {
    expect(closedBeforeTold(socket() as unknown as WebSocket, S, { discard: vi.fn() } as unknown as EarlyFrames)).toBe(false);
    expect(forgotten).toEqual([]);
  });
});
