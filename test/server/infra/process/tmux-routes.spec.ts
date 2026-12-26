// @vitest-environment node
import { onEndedForGood } from "../../../../server/session/ended-for-good.js";
import { describe, it, expect, vi } from "vitest";
import type { Express } from "express";
import { endTmuxSession, mountTmuxRoutes, type TmuxRouteDeps } from "../../../../server/infra/process/tmux-routes.js";
import { rememberSessionEnded } from "../../../../server/session/closed-sessions.js";

interface FakeRes {
  statusCode: number;
  payload: unknown;
  status(code: number): FakeRes;
  json(body: unknown): FakeRes;
}
function makeRes(): FakeRes {
  return {
    statusCode: 200,
    payload: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.payload = body;
      return this;
    },
  };
}

type Handler = (req: { headers: { origin?: string }; params: { id?: string }; body?: unknown }, res: FakeRes) => unknown;
type MountedHandler = (req: { headers: { origin?: string }; params: { id?: string }; method: string; path: string }, res: FakeRes) => unknown;

// Mount with the given deps and hand back the two handlers by path — no HTTP server
// needed (mirrors gitRemote.spec's capture pattern). The captured handler is wrapped to
// carry the method and path Express would have set: the origin guard reads both, since it
// is the same rule the central gate applies (a safe method is never judged by origin).
function mountAndCapture(deps: TmuxRouteDeps): { terminate: Handler; close: Handler; cleanup: Handler; surviving: Handler } {
  const handlers = new Map<string, Handler>();
  const app = {
    post: (p: string, h: MountedHandler) => handlers.set(p, (req, res) => h({ ...req, method: "POST", path: p }, res)),
    // The surviving-sessions listing is a GET (#1478); it is judged by the same origin rule, so it
    // is captured the same way rather than left out of this harness.
    get: (p: string, h: MountedHandler) => handlers.set(p, (req, res) => h({ ...req, method: "GET", path: p }, res)),
  } as unknown as Express;
  mountTmuxRoutes(app, deps);
  const terminate = handlers.get("/api/session/:id/terminate");
  const close = handlers.get("/api/session/:id/close");
  const cleanup = handlers.get("/api/tmux/cleanup-orphans");
  const surviving = handlers.get("/api/tmux/sessions");
  if (!terminate || !close || !cleanup || !surviving) throw new Error("routes were not mounted");
  return { terminate, close, cleanup, surviving };
}

const UUID = "01234567-89ab-cdef-0123-456789abcdef";
// The announcement settles after the response, once tmux has answered.
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function baseDeps(over: Partial<TmuxRouteDeps> = {}): TmuxRouteDeps {
  return {
    isAllowedOrigin: () => true,
    isValidSessionId: (id) => id === UUID,
    reapSession: vi.fn(),
    hasTmux: () => false,
    killTmux: vi.fn(),
    requestCellClose: vi.fn(() => () => undefined),
    markPlaced: vi.fn(),
    // The announcement asks whether the session is still closed.
    rememberClosed: vi.fn(rememberSessionEnded),
    forgetQuestion: vi.fn(),
    announceCellClose: vi.fn(),
    heldSessionIds: async () => [],
    sweep: async () => ({ reaped: [], heldBack: 0, recent: 0, unclear: 0 }),
    survivingSessions: async () => [],
    armedReapIntervalHours: () => 0,
    ...over,
  };
}

it.each<[string, Partial<TmuxRouteDeps>, boolean, boolean]>([
  ["its terminal here was ended", { reapSession: () => true }, true, true],
  ["one that a server before this one left was ended", { hasTmux: vi.fn().mockReturnValueOnce(true).mockReturnValue(false), killTmux: () => true }, true, true],
  ["tmux did not answer, so nothing was", {}, true, false],
  ["the kill was refused", { hasTmux: () => true, killTmux: () => false }, false, false],
])("tells an end from a session that is only not seen: %s", (_what, over, ended, wasKilled) => {
  expect(endTmuxSession(baseDeps({ reapSession: () => false, ...over }), UUID, "stop")).toMatchObject({ ended, wasKilled });
});

describe("a session that is ended for good", () => {
  it.each<[string, "terminate" | "close", unknown, boolean, boolean]>([
    ["by its cell's button", "terminate", { closing: true }, false, true],
    ["by asking for the close", "close", undefined, false, true],
    ["not by a restart", "terminate", undefined, false, false],
    ["not when tmux still holds it", "terminate", { closing: true }, true, false],
  ])("is told to who keeps a record of its work, %s", async (_how, route, body, isHeld, isTold) => {
    const told: string[] = [];
    onEndedForGood((id) => told.push(id));
    await mountAndCapture(baseDeps({ hasTmux: () => isHeld }))[route]({ headers: {}, params: { id: UUID }, body }, makeRes());
    expect(told).toEqual(isTold ? [UUID] : []);
  });
});

describe("what the session has asked the user", () => {
  const asked = async (route: "terminate" | "close", body?: unknown, over: Partial<TmuxRouteDeps> = {}) => {
    const deps = baseDeps(over);
    await mountAndCapture(deps)[route]({ headers: {}, params: { id: UUID }, body }, makeRes());
    return vi.mocked(deps.forgetQuestion).mock.calls;
  };
  it("goes with a session that ends, from its cell or from here", async () => {
    expect(await asked("terminate", { closing: true })).toEqual([[UUID]]);
    expect(await asked("close")).toEqual([[UUID]]);
  });
  it("goes without the cell being closed from here when the page says that it closes it", async () => {
    const deps = baseDeps();
    await mountAndCapture(deps).terminate({ headers: {}, params: { id: UUID }, body: { closing: true } }, makeRes());
    expect([deps.requestCellClose, deps.rememberClosed].flatMap((spy) => vi.mocked(spy).mock.calls)).toEqual([]);
  });
  it("stays over a restart, over a page that does not say, and while the session has not ended", async () => {
    expect(await asked("terminate", { closing: false })).toEqual([]);
    expect(await asked("terminate")).toEqual([]);
    expect(await asked("terminate", { closing: true }, { hasTmux: () => true })).toEqual([]);
  });
});

// #3067. Ends the session AND closes its cell; terminate stays as it was for the cell's own restart.
describe("mountTmuxRoutes — POST /api/session/:id/close", () => {
  it.each([
    { name: "a disallowed origin", over: { isAllowedOrigin: () => false }, id: UUID, status: 403 },
    { name: "an invalid session id", over: {}, id: "not-a-uuid", status: 400 },
  ])("rejects $name with $status and touches nothing", async ({ over, id, status }) => {
    const deps = baseDeps(over);
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id } }, res);
    expect(res.statusCode).toBe(status);
    expect(deps.requestCellClose).not.toHaveBeenCalled();
    expect(deps.reapSession).not.toHaveBeenCalled();
    expect(deps.markPlaced).not.toHaveBeenCalled();
    expect(deps.rememberClosed).not.toHaveBeenCalled();
    expect(deps.announceCellClose).not.toHaveBeenCalled();
  });

  // #4073. A cell with no socket for the exit frame is told by id, on every grid.
  it("tells every grid the cell goes once tmux answers without the session", async () => {
    const deps = baseDeps();
    const { close } = mountAndCapture(deps);
    await close({ headers: {}, params: { id: UUID } }, makeRes());
    await settle();
    expect(deps.announceCellClose).toHaveBeenCalledWith(UUID);
  });

  // A slow tmux must not hold the request: the route answers while the list is still pending.
  it("answers before tmux has, and announces once it does", async () => {
    const resolvers: Array<(held: string[]) => void> = [];
    const deps = baseDeps({ heldSessionIds: () => new Promise<string[]>((resolve) => resolvers.push(resolve)) });
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    await settle();
    expect(res.payload).toEqual({ ok: true, ended: true });
    expect(deps.announceCellClose).not.toHaveBeenCalled();
    // A cell sorted on screen before the announcement connects now, and has to find the close (#4216).
    expect(deps.rememberClosed).toHaveBeenCalledWith(UUID);
    resolvers.forEach((resolve) => resolve([]));
    await settle();
    expect(deps.announceCellClose).toHaveBeenCalledWith(UUID);
  });

  // tmux showed the session after the kill; a list that then fails must not overrule that.
  it("tells no grid when the session survived the kill, whatever the list says", async () => {
    const heldSessionIds = vi.fn(async () => null);
    const deps = baseDeps({ hasTmux: () => true, heldSessionIds });
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    await settle();
    expect(res.payload).toEqual({ ok: true, ended: false });
    expect(deps.rememberClosed).not.toHaveBeenCalled();
    expect(deps.announceCellClose).not.toHaveBeenCalled();
    expect(heldSessionIds).not.toHaveBeenCalled();
  });

  // Only tmux's own answer confirms the end: the first check saw a survivor, the kill failed, the
  // second check timed out (reading as gone), and the list then could not answer.
  it("tells no grid when the only evidence of the end is a check that may have timed out", async () => {
    const probes = [true, false];
    const deps = baseDeps({ hasTmux: () => probes.shift() ?? false, heldSessionIds: async () => null });
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    await settle();
    expect(res.payload).toEqual({ ok: true, ended: true });
    expect(deps.announceCellClose).not.toHaveBeenCalled();
  });

  // The post-kill check read gone, but the list still names it: the list wins.
  it("tells no grid when the post-kill check reads gone but tmux still lists the session", async () => {
    const heldSessionIds = vi.fn(async () => [UUID]);
    const deps = baseDeps({ hasTmux: () => false, heldSessionIds });
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    await settle();
    expect(res.payload).toEqual({ ok: true, ended: true });
    expect(heldSessionIds).toHaveBeenCalledTimes(1);
    expect(deps.announceCellClose).not.toHaveBeenCalled();
  });

  // A failed tmux answer reads like an absent session; a grid acting on that would drop a live one.
  it.each([
    { name: "tmux still holds it", held: [UUID] },
    { name: "tmux could not be asked", held: null },
  ])("tells no grid while $name", async ({ held }) => {
    const deps = baseDeps({ heldSessionIds: async () => held });
    const { close } = mountAndCapture(deps);
    await close({ headers: {}, params: { id: UUID } }, makeRes());
    await settle();
    expect(deps.announceCellClose).not.toHaveBeenCalled();
  });

  it("logs a tmux answer that throws, and tells no grid", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const deps = baseDeps({ heldSessionIds: () => Promise.reject(new Error("boom")) });
    const { close } = mountAndCapture(deps);
    await close({ headers: {}, params: { id: UUID } }, makeRes());
    await settle();
    expect(deps.announceCellClose).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(UUID));
    warn.mockRestore();
  });

  // The reap kills the pty, and the pty's exit is what sends the cell its frame: marked after the
  // reap, the frame would already have gone out saying the session did not end.
  it("asks for the cell to close BEFORE it reaps, then marks the session placed", async () => {
    const order: string[] = [];
    const deps = baseDeps({
      requestCellClose: vi.fn(() => {
        order.push("requestCellClose");
        return () => void order.push("withdrawn");
      }),
      reapSession: vi.fn(() => order.push("reap") > 0),
      markPlaced: vi.fn(() => void order.push("markPlaced")),
    });
    const { close } = mountAndCapture(deps);
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    expect(order).toEqual(["requestCellClose", "reap", "markPlaced"]);
    expect(deps.requestCellClose).toHaveBeenCalledWith(UUID);
    expect(res.payload).toEqual({ ok: true, ended: true });
  });

  it("leaves one that could not be ended its cell, or its wait for one", async () => {
    const withdraw = vi.fn();
    const deps = baseDeps({ hasTmux: () => true, requestCellClose: vi.fn(() => withdraw) });
    const { close } = mountAndCapture(deps);
    await close({ headers: {}, params: { id: UUID } }, makeRes());
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(deps.markPlaced).not.toHaveBeenCalled();
  });

  it("kills a leftover tmux orphan, and says so only when it is gone", async () => {
    let alive = true;
    const killTmux = vi.fn();
    const { close } = mountAndCapture(baseDeps({ killTmux, hasTmux: () => alive }));
    const res = makeRes();
    await close({ headers: {}, params: { id: UUID } }, res);
    expect(killTmux).toHaveBeenCalledWith(UUID);
    expect(res.payload).toEqual({ ok: true, ended: false });
    alive = false;
  });
});

describe("mountTmuxRoutes — POST /api/session/:id/terminate", () => {
  // The cell's own restart (#1918) and token switch (#2950) call this with the cell attached.
  it("never asks the cell to close, but marks the session placed", async () => {
    const deps = baseDeps();
    const { terminate } = mountAndCapture(deps);
    await terminate({ headers: {}, params: { id: UUID } }, makeRes());
    await settle();
    expect(deps.requestCellClose).not.toHaveBeenCalled();
    expect(deps.markPlaced).toHaveBeenCalledWith(UUID);
    expect(deps.rememberClosed).not.toHaveBeenCalled();
    expect(deps.announceCellClose).not.toHaveBeenCalled();
  });

  it("rejects a disallowed origin with 403 and reaps nothing", async () => {
    const reapSession = vi.fn();
    const { terminate } = mountAndCapture(baseDeps({ isAllowedOrigin: () => false, reapSession }));
    const res = makeRes();
    await terminate({ headers: { origin: "https://evil.example" }, params: { id: UUID } }, res);
    expect(res.statusCode).toBe(403);
    expect(reapSession).not.toHaveBeenCalled();
  });

  it("rejects an invalid session id with 400 and reaps nothing", async () => {
    const reapSession = vi.fn();
    const { terminate } = mountAndCapture(baseDeps({ reapSession }));
    const res = makeRes();
    await terminate({ headers: {}, params: { id: "not-a-uuid" } }, res);
    expect(res.statusCode).toBe(400);
    expect(reapSession).not.toHaveBeenCalled();
  });

  it("reaps the session and kills a leftover tmux orphan", async () => {
    const reapSession = vi.fn();
    let alive = true; // the orphan is there until killTmux takes it
    const killTmux = vi.fn(() => {
      alive = false;
      return true;
    });
    const { terminate } = mountAndCapture(baseDeps({ reapSession, killTmux, hasTmux: () => alive }));
    const res = makeRes();
    await terminate({ headers: {}, params: { id: UUID } }, res);
    expect(reapSession).toHaveBeenCalledWith(UUID);
    expect(killTmux).toHaveBeenCalledWith(UUID); // tmux still present after reap → killed directly
    expect(res.payload).toEqual({ ok: true, ended: true });
  });

  it("does not kill tmux directly when reap already removed it", async () => {
    const killTmux = vi.fn();
    const { terminate } = mountAndCapture(baseDeps({ killTmux, hasTmux: () => false }));
    const res = makeRes();
    await terminate({ headers: {}, params: { id: UUID } }, res);
    expect(killTmux).not.toHaveBeenCalled();
    expect(res.payload).toEqual({ ok: true, ended: true });
  });

  // `ended` is the post-condition, and the only caller that can act on it is the restart: it
  // reconnects on this answer, and reconnecting to a session that survived ATTACHES the process it
  // was asked to replace. So a kill that did not take must not read as a 200 that did.
  it("reports NOT ended when the tmux session outlives the kill", async () => {
    const killTmux = vi.fn(); // fails silently: the session is still there afterwards
    const { terminate } = mountAndCapture(baseDeps({ killTmux, hasTmux: () => true }));
    const res = makeRes();
    await terminate({ headers: {}, params: { id: UUID } }, res);
    expect(killTmux).toHaveBeenCalledWith(UUID);
    expect(res.payload).toEqual({ ok: true, ended: false });
  });
});

describe("mountTmuxRoutes — POST /api/tmux/cleanup-orphans", () => {
  const swept = { reaped: ["orphan-1", "orphan-2"], heldBack: 1, recent: 3, unclear: 0 };

  it("rejects a disallowed origin with 403 and sweeps nothing", async () => {
    const sweep = vi.fn(async () => swept);
    const { cleanup } = mountAndCapture(baseDeps({ isAllowedOrigin: () => false, sweep }));
    const res = makeRes();
    await cleanup({ headers: { origin: "https://evil.example" }, params: {} }, res);
    expect(res.statusCode).toBe(403);
    expect(sweep).not.toHaveBeenCalled();
  });

  // The route no longer carries the decision. It used to select orphans itself against
  // `isResumableTmuxSession` — a predicate made of permanent records, which is why it ended almost
  // nothing (#1467). One rule now, in session/reaping/reap-idle-sessions.ts, and it is the same one the
  // server runs at boot; what is pinned here is that the route reports it faithfully.
  it("answers with exactly what the sweep ended", async () => {
    const { cleanup } = mountAndCapture(baseDeps({ sweep: async () => swept }));
    const res = makeRes();
    await cleanup({ headers: {}, params: {} }, res);
    expect(res.payload).toEqual({ killed: ["orphan-1", "orphan-2"], killedCount: 2 });
  });

  it("says it ended nothing rather than failing when everything is in use", async () => {
    const { cleanup } = mountAndCapture(baseDeps({ sweep: async () => ({ reaped: [], heldBack: 4, recent: 0, unclear: 0 }) }));
    const res = makeRes();
    await cleanup({ headers: {}, params: {} }, res);
    expect(res.payload).toEqual({ killed: [], killedCount: 0 });
  });
});

// The Settings list's own route (#1478). Read-only, and still judged by origin: it names every
// directory this machine has agents in, which is not something a page from elsewhere may read.
describe("mountTmuxRoutes — GET /api/tmux/sessions", () => {
  const ROW = { key: "s-1", cwd: "/repo", agent: "claude" as const, idleSeconds: 60, attached: false, resumable: true, reapable: false };

  it("answers with what the builder produced, untouched", async () => {
    const { surviving } = mountAndCapture(baseDeps({ survivingSessions: async () => [ROW] }));
    const res = makeRes();
    await surviving({ headers: {}, params: {} }, res);
    expect(res.payload).toEqual({ sessions: [ROW], armedReapIntervalHours: 0 });
  });

  // The cadence this PROCESS armed, which the saved config cannot tell the screen: the timer is
  // set once at boot and not re-armed on a POST (#2184). Carried on this response because the
  // section already reads it, rather than as a route of its own.
  it("reports the cadence the running server actually armed", async () => {
    const { surviving } = mountAndCapture(baseDeps({ armedReapIntervalHours: () => 6 }));
    const res = makeRes();
    await surviving({ headers: {}, params: {} }, res);
    expect(res.payload).toEqual({ sessions: [], armedReapIntervalHours: 6 });
  });

  // Asked per request, not captured at mount: a value read once would be the boot value forever,
  // which is the very mistake this field exists to correct.
  it("asks for the armed cadence on every request", async () => {
    const armedReapIntervalHours = vi.fn(() => 2);
    const { surviving } = mountAndCapture(baseDeps({ armedReapIntervalHours }));
    await surviving({ headers: {}, params: {} }, makeRes());
    await surviving({ headers: {}, params: {} }, makeRes());
    expect(armedReapIntervalHours).toHaveBeenCalledTimes(2);
  });

  // Safe methods are EXEMPT from the origin rule on purpose (same-origin-guard.ts, #1094): a
  // cross-site `<img>` sends no Origin header and neither does a legitimate local fetch, so
  // refusing by origin blocks the second without stopping the first. A page from elsewhere still
  // cannot READ this — that is the browser's job, not ours. Pinned because the opposite reading is
  // the tempting one, and "hardening" it would break the app's own page.
  it("is not refused by origin, the way a state-changing route is", async () => {
    const { surviving, cleanup } = mountAndCapture(baseDeps({ isAllowedOrigin: () => false, survivingSessions: async () => [ROW] }));
    const read = makeRes();
    await surviving({ headers: { origin: "https://elsewhere.example" }, params: {} }, read);
    expect(read.payload).toEqual({ sessions: [ROW], armedReapIntervalHours: 0 });

    const write = makeRes();
    await cleanup({ headers: { origin: "https://elsewhere.example" }, params: {} }, write);
    expect(write.statusCode).toBe(403);
  });
});
