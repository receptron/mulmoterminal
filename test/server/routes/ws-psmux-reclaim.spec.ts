// @vitest-environment node
//
// A psmux server that answers nothing is ended BEFORE the connection reads tmux liveness (#4187), so
// the workspace check, the resume, the launcher and the worktree env all treat it as a cold start.
// It is ended only once the wrong-agent guard has let the cell through, inside the session's connect
// turn, and never for a cell that left. A connection that read the server before ANOTHER one ended
// it is closed at admission, so its client reconnects and decides again.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { WebSocket } from "ws";

type Outcome = "ended" | "inconclusive" | "answering" | "skipped";
const order: string[] = [];
const state = {
  psmux: true,
  foreign: null as string | null,
  outcomes: [] as Outcome[],
  leaving: null as Sock | null,
  wantedAfter: true,
  hold: Promise.resolve(),
  probe: null as unknown,
};
const ptys = new Map<string, unknown>();

type Sock = { readyState: number; OPEN: number; close: ReturnType<typeof vi.fn>; send: () => void };
const sock = (): Sock => ({ readyState: 1, OPEN: 1, close: vi.fn(), send: () => undefined });

vi.mock("../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/registry.js")>()),
  ptys,
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxReclaimApplies: () => state.psmux,
  tmuxReclaimUnansweringSession: async (id: string, stillWanted: () => boolean) => {
    order.push(`reclaim ${id} wanted=${stillWanted()}`);
    await state.hold;
    order.push(`reclaimed ${id}`);
    if (state.leaving) state.leaving.readyState = 3;
    state.wantedAfter = stillWanted();
    return state.outcomes.shift() ?? "ended";
  },
}));
vi.mock("../../../server/session/reaping/survivor-agent-guard.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/reaping/survivor-agent-guard.js")>()),
  foreignTmuxSurvivorReason: async (kind: string, id: string, probe: unknown) => {
    order.push(`guard ${kind} ${id}`);
    state.probe = probe;
    return state.foreign;
  },
}));

const { reclaimBeforeResolving, serverEndedSinceResolving } = await import("../../../server/routes/ws-psmux-reclaim.js");
const { tmuxHasSessionAsync } = await import("../../../server/infra/process/tmux.js");

const SESSION = "11111111-2222-3333-4444-555555555555";
const OTHER = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const early = { discard: vi.fn() };
const asWs = (socket: Sock) => socket as unknown as WebSocket;
const reclaim = (socket: Sock = sock(), requested: string | null = SESSION) => reclaimBeforeResolving(asWs(socket), "claude", requested, early as never);
const stale = (socket: Sock, id = SESSION) => serverEndedSinceResolving(asWs(socket), "claude", id, early as never);

beforeEach(() => {
  order.splice(0);
  ptys.clear();
  Object.assign(state, { psmux: true, foreign: null, outcomes: [], leaving: null, wantedAfter: true, hold: Promise.resolve(), probe: null });
  early.discard.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("reclaimBeforeResolving", () => {
  it("reclaims after the guard passes, asking whether the cell is still there", async () => {
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([`guard claude ${SESSION}`, `reclaim ${SESSION} wanted=true`, `reclaimed ${SESSION}`]);
    // Asked through the asynchronous probe, so the guard does not block the event loop on tmux.
    expect(state.probe).toBe(tmuxHasSessionAsync);
  });

  it("lets two connects for one session reclaim one after the other, never together", async () => {
    let release: () => void = () => undefined;
    state.hold = new Promise<void>((resolve) => (release = resolve));
    const both = Promise.all([reclaim(), reclaim()]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual([`guard claude ${SESSION}`, `reclaim ${SESSION} wanted=true`]);
    release();
    await both;
    expect(order.slice(2)).toEqual([`reclaimed ${SESSION}`, `guard claude ${SESSION}`, `reclaim ${SESSION} wanted=true`, `reclaimed ${SESSION}`]);
  });

  it("ends nothing for a cell the guard refuses, and leaves the refusal to admission", async () => {
    state.foreign = "this session is a codex session";
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([`guard claude ${SESSION}`]);
  });

  it("does nothing when this process already holds the session", async () => {
    ptys.set(SESSION, {});
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([]);
  });

  // Null, not a resolved promise: awaiting even that would put a real tmux connection behind
  // whatever else is queued, which main never did.
  it("hands back nothing to wait for on a real tmux, or for a fresh cell", () => {
    state.psmux = false;
    expect(reclaim()).toBeNull();
    state.psmux = true;
    expect(reclaim(sock(), null)).toBeNull();
    expect(order).toEqual([]);
  });

  it("stops the connection when the cell left during the reclaim, and tells the reclaim", async () => {
    const leaving = sock();
    state.leaving = leaving;
    expect(await reclaim(leaving)).toBe(false);
    expect(early.discard).toHaveBeenCalled();
    expect(state.wantedAfter).toBe(false);
  });

  it("leaves a socket that closed meanwhile to the later checks when no reclaim ran", async () => {
    const leaving = sock();
    Object.assign(state, { leaving, outcomes: ["skipped"] });
    expect(await reclaim(leaving)).toBe(true);
    expect(early.discard).not.toHaveBeenCalled();
  });
});

describe("serverEndedSinceResolving", () => {
  it("closes a connection that read the server before another connection ended it", async () => {
    const first = sock();
    const second = sock();
    state.outcomes = ["inconclusive", "ended"];
    await Promise.all([reclaim(first), reclaim(second)]);
    expect(stale(first)).toBe(true);
    expect(first.close).toHaveBeenCalled();
    expect(early.discard).toHaveBeenCalled();
    expect(stale(second)).toBe(false);
    expect(second.close).not.toHaveBeenCalled();
  });

  it("lets a connection through when nothing was ended after it read, or it read another session", async () => {
    const socket = sock();
    state.outcomes = ["answering"];
    await reclaim(socket);
    expect(stale(socket)).toBe(false);
    state.outcomes = ["ended"];
    await reclaim(sock());
    expect(stale(socket, OTHER)).toBe(false);
    expect(stale(sock())).toBe(false);
    expect(socket.close).not.toHaveBeenCalled();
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

  it("is admitted inside its session's connect turn, where a stale read is caught", () => {
    const turns = source.split("await sessionConnects(sessionId, async () => {").slice(1);
    expect(turns).toHaveLength(6);
    turns.forEach((turn) => expect(turn.slice(0, 600)).toMatch(/admitAgentSession\(ws, |admitInSessionDir\(ws, /));
    expect(source).toMatch(/return \(await admitAgentSession\(ws, kind, \{ requested, sessionId, live, cwd: sessionDir/);
    const admission = source.slice(source.indexOf("export async function admitAgentSession("));
    expect(admission.slice(0, 1200)).toMatch(/\} = session;\n\s+if \(serverEndedSinceResolving\(ws, kind, sessionId, early\)\) return false;/);
  });
});
