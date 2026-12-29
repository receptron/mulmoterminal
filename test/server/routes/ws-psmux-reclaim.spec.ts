// @vitest-environment node
//
// A psmux server that answers nothing is ended BEFORE the connection reads tmux liveness (#4187), so
// the workspace check, the resume, the launcher and the worktree env all treat it as a cold start.
// The wrong-agent guard is asked only for a server about to be ended, and a cell that left never
// gets one ended. On psmux, connections to one session run one at a time from reclaim to placement.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { WebSocket } from "ws";
import type { PsmuxReclaimCell } from "../../../server/infra/process/psmuxReclaim.js";

const order: string[] = [];
const state = {
  psmux: true,
  foreign: null as string | null,
  wouldEnd: true,
  leaving: false,
  closeDuringGuard: false,
  duringEnd: () => {},
  probe: null as unknown,
};
const ptys = new Map<string, unknown>();

vi.mock("../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/registry.js")>()),
  ptys,
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxReclaimApplies: () => state.psmux,
  // In the real one's order: the cell is asked only when two silent reads would end the server, and
  // whether it is still connected is asked again after the authorization, right before the end.
  tmuxReclaimUnansweringSession: async (id: string, cell: PsmuxReclaimCell) => {
    order.push(`reclaim ${id}`);
    if (state.leaving) socket.readyState = 3;
    if (!state.wouldEnd) return "answering";
    if (!cell.connected()) return "abandoned";
    if (!(await cell.authorized())) return "refused";
    if (!cell.connected()) return "abandoned";
    order.push("end");
    state.duringEnd();
    return "ended";
  },
}));
vi.mock("../../../server/session/reaping/survivor-agent-guard.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/reaping/survivor-agent-guard.js")>()),
  foreignTmuxSurvivorReason: async (kind: string, id: string, probe: unknown) => {
    order.push(`guard ${kind} ${id}`);
    state.probe = probe;
    if (state.closeDuringGuard) socket.readyState = 3;
    return state.foreign;
  },
}));

const { onePerPsmuxSession, reclaimBeforeResolving } = await import("../../../server/routes/ws-psmux-reclaim.js");
const { forgetJustEnded, hasJustEnded } = await import("../../../server/session/just-ended.js");
const { tmuxHasSessionAsync } = await import("../../../server/infra/process/tmux.js");
const { acceptTerminalConnection } = await import("../../../server/routes/ws-accept.js");

const SESSION = "11111111-2222-3333-4444-555555555555";
const early = { discard: vi.fn() };
const fakeSocket = () => ({ readyState: 1, OPEN: 1, close: vi.fn(), send: () => undefined, on: vi.fn(), off: vi.fn() });
let socket = fakeSocket();
const asWs = (s: ReturnType<typeof fakeSocket>) => s as unknown as WebSocket;
const reclaim = (requested: string | null = SESSION) => reclaimBeforeResolving(asWs(socket), "claude", requested, early as never);

beforeEach(() => {
  order.splice(0);
  ptys.clear();
  socket = fakeSocket();
  Object.assign(state, { psmux: true, foreign: null, wouldEnd: true, leaving: false, closeDuringGuard: false, duringEnd: () => {}, probe: null });
  forgetJustEnded(SESSION);
  early.discard.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("reclaimBeforeResolving", () => {
  it("asks the guard, through the asynchronous probe, only before ending the server", async () => {
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([`reclaim ${SESSION}`, `guard claude ${SESSION}`, "end"]);
    expect(state.probe).toBe(tmuxHasSessionAsync);
  });

  it("walks no evidence for a server that answers", async () => {
    state.wouldEnd = false;
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([`reclaim ${SESSION}`]);
  });

  it("ends nothing for a cell the guard refuses, and leaves the refusal to admission", async () => {
    state.foreign = "this session is a codex session";
    expect(await reclaim()).toBe(true);
    expect(order).not.toContain("end");
    expect(early.discard).not.toHaveBeenCalled();
  });

  // Its hooks may still be on their way (#4396), and nothing opens here to take the note back.
  it("knows the session for ended when the cell leaves while its server is ended", async () => {
    state.duringEnd = () => {
      socket.readyState = 3;
    };
    expect(await reclaim()).toBe(false);
    expect(hasJustEnded(SESSION)).toBe(true);
  });

  it("does not take a session for ended whose server was left alone, or that was opened meanwhile", async () => {
    state.wouldEnd = false;
    await reclaim();
    expect(hasJustEnded(SESSION)).toBe(false);
    state.wouldEnd = true;
    state.duringEnd = () => {
      ptys.set(SESSION, {});
    };
    await reclaim();
    expect(hasJustEnded(SESSION)).toBe(false);
  });

  it("ends nothing for a cell that leaves while the guard runs, and stops the connection", async () => {
    state.closeDuringGuard = true;
    expect(await reclaim()).toBe(false);
    expect(order).toEqual([`reclaim ${SESSION}`, `guard claude ${SESSION}`]);
    expect(early.discard).toHaveBeenCalled();
  });

  it("ends nothing for a cell that left, without asking the guard, and stops the connection", async () => {
    state.leaving = true;
    expect(await reclaim()).toBe(false);
    expect(order).toEqual([`reclaim ${SESSION}`]);
    expect(early.discard).toHaveBeenCalled();
  });

  // Null, not a resolved promise: awaiting even that would put a real tmux connection behind
  // whatever else is queued, which main never did.
  it("hands back nothing to wait for on a real tmux, for a fresh cell, or for a session held here", () => {
    state.psmux = false;
    expect(reclaim()).toBeNull();
    state.psmux = true;
    expect(reclaim(null)).toBeNull();
    ptys.set(SESSION, {});
    expect(reclaim()).toBeNull();
    expect(order).toEqual([]);
  });
});

describe("onePerPsmuxSession", () => {
  const request = { url: `/ws?session=${SESSION}` };

  it("runs a second connection to the same session only once the first is placed", async () => {
    let release: () => void = () => undefined;
    const first = fakeSocket();
    const second = fakeSocket();
    const both = Promise.all([
      onePerPsmuxSession(asWs(first), request, async () => {
        order.push("first starts");
        await new Promise<void>((resolve) => (release = resolve));
        order.push("first placed");
      }),
      onePerPsmuxSession(asWs(second), request, async () => void order.push("second starts")),
    ]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["first starts"]);
    // The waiting socket was accepted at once, so its frames are buffered while it waits.
    expect(second.on).toHaveBeenCalled();
    release();
    await both;
    expect(order).toEqual(["first starts", "first placed", "second starts"]);
  });

  it("skips a connection that closed while it waited, and runs the next one", async () => {
    let release: () => void = () => undefined;
    const middle = fakeSocket();
    const skipped = vi.fn(() => Promise.resolve());
    const all = Promise.all([
      onePerPsmuxSession(asWs(fakeSocket()), request, async () => {
        await new Promise<void>((resolve) => (release = resolve));
        order.push("first placed");
      }),
      onePerPsmuxSession(asWs(middle), request, skipped),
      onePerPsmuxSession(asWs(fakeSocket()), request, async () => void order.push("third starts")),
    ]);
    await new Promise((resolve) => setImmediate(resolve));
    middle.readyState = 3;
    release();
    await all;
    expect(skipped).not.toHaveBeenCalled();
    expect(order).toEqual(["first placed", "third starts"]);
  });

  it("starts at once, with no wait, on a real tmux or for a fresh cell", () => {
    state.psmux = false;
    const connect = vi.fn(() => Promise.resolve());
    void onePerPsmuxSession(asWs(fakeSocket()), request, connect);
    state.psmux = true;
    void onePerPsmuxSession(asWs(fakeSocket()), { url: "/ws" }, connect);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("accepts a socket once, so the handler's own acceptance keeps the frames buffered while it waited", () => {
    const sock = fakeSocket();
    expect(acceptTerminalConnection(sock, request)).toBe(acceptTerminalConnection(sock, request));
    expect(sock.on).toHaveBeenCalledTimes(1);
  });
});

const source = readFileSync(new URL("../../../server/routes/ws-routes.ts", import.meta.url), "utf8");

describe("every agent connection", () => {
  it("reclaims first, without an await when there is nothing to do, before its workspace check", () => {
    const lines = source.split("\n");
    const refusals = lines.flatMap((line, i) => (/refuseUnusableWorkspace\(ws, (\S+), unusable, requested\)/.test(line) ? [i] : []));
    expect(refusals).toHaveLength(6);
    refusals.forEach((i) => {
      const kind = /refuseUnusableWorkspace\(ws, (\S+), unusable/.exec(lines[i] ?? "")?.[1] ?? "";
      expect(lines[i - 1]).toContain("if (reclaim && !(await reclaim)) return;");
      expect(lines[i - 2]).toContain(`const reclaim = reclaimBeforeResolving(ws, ${kind}, requested, early);`);
      expect(lines[i - 3]).toContain("acceptTerminalConnection(ws, req)");
    });
  });

  it("is mounted behind the check for a closed session, one psmux connection at a time, except the run terminal", () => {
    const mount = source.slice(source.indexOf("export function mountTerminalWebSockets("));
    const mounts = mount.split(/\.on\(\s*"connection",\s*\(ws, req\) =>/).slice(1);
    expect(mounts).toHaveLength(9);
    const wrapped = mounts.filter((mounted) => /^\s*void connectSession\(ws, req, \(\) =>\s*handle\w+Connection\(/.test(mounted));
    expect(wrapped).toHaveLength(8);
    const guard = readFileSync(new URL("../../../server/routes/ws-closed-session.ts", import.meta.url), "utf8");
    expect(guard).toMatch(/const connectNow = [^;]*=>\s*unlessClosed\(ws, req, \(\) => onePerPsmuxSession\(ws, req, connect\)\);/);
    expect(mounts.filter((mounted) => mounted.trimStart().startsWith("handleRunConnection("))).toHaveLength(1);
  });

  it("is admitted inside its session's connect turn", () => {
    const turns = source.split("await sessionConnects(sessionId, async () => {").slice(1);
    expect(turns).toHaveLength(6);
    turns.forEach((turn) => expect(turn.slice(0, 600)).toMatch(/admitAgentSession\(ws, |admitInSessionDir\(ws, /));
    expect(source).toMatch(/return \(await admitAgentSession\(ws, kind, \{ requested, sessionId, live, cwd: sessionDir/);
  });
});
