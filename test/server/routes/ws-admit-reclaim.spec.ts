// @vitest-environment node
//
// A cell naming a session goes through admitRequestedSession, which first ends a psmux server that
// no longer answers (#4187), so what follows reads that session as gone and resumes it.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { WebSocket } from "ws";

const order: string[] = [];
let alive = true;
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxHasSession: (id: string) => (order.push(`has ${id}`), alive),
  tmuxReclaimUnansweringSession: async (id: string) => {
    order.push(`reclaim ${id}`);
    alive = false;
    return "ended";
  },
}));

const { admitRequestedSession } = await import("../../../server/routes/ws-admit.js");
const { ptys } = await import("../../../server/session/registry.js");

const SESSION = "11111111-2222-3333-4444-555555555555";
const fakeWs = () => ({ readyState: 1, OPEN: 1, send: () => undefined, close: () => undefined }) as unknown as WebSocket;

beforeEach(() => {
  order.splice(0);
  alive = true;
  ptys.clear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("admitRequestedSession", () => {
  it("reclaims before anything reads whether the session is alive", async () => {
    expect(await admitRequestedSession(fakeWs(), "claude", "the directory is gone", SESSION)).toBe(true);
    expect(order).toEqual([`reclaim ${SESSION}`, `has ${SESSION}`]);
  });

  it("reclaims nothing for a fresh session", async () => {
    expect(await admitRequestedSession(fakeWs(), "claude", null, null)).toBe(false);
    expect(order).toEqual([]);
  });

  it("reclaims nothing for a session this process already holds", async () => {
    ptys.set(SESSION, { cwd: "/wherever" } as never);
    expect(await admitRequestedSession(fakeWs(), "claude", null, SESSION)).toBe(false);
    expect(order).toEqual([]);
  });
});

describe("every connection that can name a session", () => {
  it("is admitted through admitRequestedSession", () => {
    const source = readFileSync(new URL("../../../server/routes/ws-routes.ts", import.meta.url), "utf8");
    const direct = [...source.matchAll(/refuseUnusableWorkspace\(ws, [^,]+, unusable, (\w+)\)/g)].map((match) => match[1]);
    expect(direct.filter((requested) => requested !== "null")).toEqual([]);
  });
});
