// @vitest-environment node
//
// A cell that would attach a surviving session gets a psmux server that answers nothing ended first
// (#4187), and only once the wrong-agent guard has let it through, so a cell opened from the wrong
// agent can never end another agent's session.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { WebSocket } from "ws";

const order: string[] = [];
const state = { foreign: null as string | null, leaveDuringReclaim: false, reclaimRan: true, wantedAfter: true };
const socket = { readyState: 1, OPEN: 1, sent: [] as string[], send: (raw: string) => socket.sent.push(raw), close: () => undefined };

vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxReclaimUnansweringSession: async (id: string, stillWanted: () => boolean) => {
    order.push(`reclaim ${id} wanted=${stillWanted()}`);
    if (state.leaveDuringReclaim) socket.readyState = 3;
    state.wantedAfter = stillWanted();
    return state.reclaimRan ? "ended" : "skipped";
  },
}));
vi.mock("../../../server/session/reaping/survivor-agent-guard.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/reaping/survivor-agent-guard.js")>()),
  foreignTmuxSurvivorReason: async (kind: string, id: string) => (order.push(`guard ${kind} ${id}`), state.foreign),
}));

const { admitAgentSession } = await import("../../../server/routes/ws-routes.js");

const SESSION = "11111111-2222-3333-4444-555555555555";
const early = { discard: vi.fn() };
const admit = (live: unknown = undefined) =>
  admitAgentSession(socket as unknown as WebSocket, "claude", {
    requested: SESSION,
    sessionId: SESSION,
    live: live as never,
    cwd: "/wherever",
    devTerminal: false,
    worktreeLimited: false,
    early: early as never,
  });
const announced = () => socket.sent.filter((raw) => raw.includes('"type":"session"'));

beforeEach(() => {
  order.splice(0);
  socket.sent.splice(0);
  socket.readyState = 1;
  Object.assign(state, { foreign: null, leaveDuringReclaim: false, reclaimRan: true });
  early.discard.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("admitAgentSession and the psmux reclaim", () => {
  it("reclaims after the guard passes, asking whether the cell is still there, then admits", async () => {
    expect(await admit()).toBe(true);
    expect(order).toEqual([`guard claude ${SESSION}`, `reclaim ${SESSION} wanted=true`]);
    expect(announced()).toHaveLength(1);
  });

  it("reclaims nothing for a cell the guard refuses", async () => {
    state.foreign = "this session is a codex session";
    expect(await admit()).toBe(false);
    expect(order).toEqual([`guard claude ${SESSION}`]);
  });

  it("reclaims nothing when this process already holds the session", async () => {
    expect(await admit({ cwd: "/wherever" })).toBe(true);
    expect(order).toEqual([]);
  });

  it("stops before announcing anything when the cell left during the reclaim", async () => {
    state.leaveDuringReclaim = true;
    expect(await admit()).toBe(false);
    expect(announced()).toHaveLength(0);
    expect(early.discard).toHaveBeenCalled();
    // The reclaim itself is told, so it ends nothing for a cell that is gone.
    expect(state.wantedAfter).toBe(false);
  });
});

describe("admitAgentSession where no reclaim runs (a real tmux)", () => {
  it("leaves a socket that closed meanwhile to the checks that were already there", async () => {
    Object.assign(state, { leaveDuringReclaim: true, reclaimRan: false });
    expect(await admit()).toBe(true);
    expect(early.discard).not.toHaveBeenCalled();
  });
});

describe("every agent connection", () => {
  it("is admitted through admitAgentSession inside its session's connect turn", () => {
    const source = readFileSync(new URL("../../../server/routes/ws-routes.ts", import.meta.url), "utf8");
    const turns = source.split("await sessionConnects(sessionId, async () => {").slice(1);
    expect(turns.length).toBeGreaterThanOrEqual(6);
    turns.forEach((turn) => expect(turn.slice(0, 600)).toMatch(/admitAgentSession\(ws, |admitInSessionDir\(ws, /));
    expect(source).toMatch(/return \(await admitAgentSession\(ws, kind, \{ requested, sessionId, live, cwd: sessionDir/);
  });
});
