// @vitest-environment node
//
// A psmux server that answers nothing is ended BEFORE the connection reads tmux liveness (#4187), so
// the workspace check, the resume, the launcher and the worktree env all treat it as a cold start.
// It is ended only once the wrong-agent guard has let the cell through, inside the session's connect
// turn, and never for a cell that left.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { WebSocket } from "ws";

const order: string[] = [];
const state = { psmux: true, foreign: null as string | null, leaveDuringReclaim: false, reclaimRan: true, wantedAfter: true, hold: Promise.resolve() };
const socket = { readyState: 1, OPEN: 1, sent: [] as string[], send: (raw: string) => socket.sent.push(raw), close: () => undefined };
const ptys = new Map<string, unknown>();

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
    if (state.leaveDuringReclaim) socket.readyState = 3;
    state.wantedAfter = stillWanted();
    return state.reclaimRan ? "ended" : "skipped";
  },
}));
vi.mock("../../../server/session/reaping/survivor-agent-guard.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/reaping/survivor-agent-guard.js")>()),
  foreignTmuxSurvivorReason: async (kind: string, id: string) => (order.push(`guard ${kind} ${id}`), state.foreign),
}));

const { reclaimBeforeResolving } = await import("../../../server/routes/ws-psmux-reclaim.js");

const SESSION = "11111111-2222-3333-4444-555555555555";
const early = { discard: vi.fn() };
const reclaim = (requested: string | null = SESSION) => reclaimBeforeResolving(socket as unknown as WebSocket, "claude", requested, early as never);

beforeEach(() => {
  order.splice(0);
  ptys.clear();
  socket.readyState = 1;
  Object.assign(state, { psmux: true, foreign: null, leaveDuringReclaim: false, reclaimRan: true, wantedAfter: true, hold: Promise.resolve() });
  early.discard.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("reclaimBeforeResolving", () => {
  it("reclaims after the guard passes, asking whether the cell is still there", async () => {
    expect(await reclaim()).toBe(true);
    expect(order).toEqual([`guard claude ${SESSION}`, `reclaim ${SESSION} wanted=true`, `reclaimed ${SESSION}`]);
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

  it("does nothing on a real tmux, or for a fresh cell", async () => {
    state.psmux = false;
    expect(await reclaim()).toBe(true);
    state.psmux = true;
    expect(await reclaim(null)).toBe(true);
    expect(order).toEqual([]);
  });

  it("stops the connection when the cell left during the reclaim, and tells the reclaim", async () => {
    state.leaveDuringReclaim = true;
    expect(await reclaim()).toBe(false);
    expect(early.discard).toHaveBeenCalled();
    expect(state.wantedAfter).toBe(false);
  });

  it("leaves a socket that closed meanwhile to the later checks when no reclaim ran", async () => {
    Object.assign(state, { leaveDuringReclaim: true, reclaimRan: false });
    expect(await reclaim()).toBe(true);
    expect(early.discard).not.toHaveBeenCalled();
  });
});

describe("every agent connection", () => {
  it("reclaims first, before its workspace check and its session resolution", () => {
    const source = readFileSync(new URL("../../../server/routes/ws-routes.ts", import.meta.url), "utf8");
    const lines = source.split("\n");
    const refusals = lines.flatMap((line, i) => (/refuseUnusableWorkspace\(ws, (\S+), unusable, requested\)/.test(line) ? [i] : []));
    expect(refusals).toHaveLength(6);
    refusals.forEach((i) => {
      const kind = /refuseUnusableWorkspace\(ws, (\S+), unusable/.exec(lines[i] ?? "")?.[1] ?? "";
      expect(lines[i - 1]).toContain(`if (!(await reclaimBeforeResolving(ws, ${kind}, requested, early))) return;`);
      expect(lines[i - 2]).toContain("acceptTerminalConnection(ws, req)");
    });
  });
});
