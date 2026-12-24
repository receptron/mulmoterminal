// @vitest-environment node
// Which sessions are waiting for a grid cell, and — the part that matters — which stop waiting.
//
// The mark exists for the case nobody is looking: a task firing at 3am, a chat the phone started,
// one an agent started from another session. So the two things worth pinning are that it SURVIVES
// (it is persisted, and a restart is exactly what happens before anyone opens a tab) and that it
// is CLEARED once a cell has the session — otherwise every load re-adopts what the last one took.
//
// node:fs is mocked rather than moving HOME: process.env is shared by every file in a vitest
// worker (tool-group-reset.spec's pattern).
import { describe, it, expect, vi, beforeEach } from "vitest";

import { mockedFileName } from "../../support/mockFsPath.js";

const appended: { file: string; data: string }[] = [];
let readBack: Record<string, string> = {};

vi.mock("node:fs", () => {
  const promises = {
    readFile: vi.fn(async (file: unknown) => readBack[mockedFileName(file)] ?? ""),
    appendFile: vi.fn(async (file: string, data: string) => {
      appended.push({ file: String(file), data });
    }),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
  };
  return { promises, default: { promises } };
});

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

async function freshRegistry() {
  vi.resetModules();
  appended.length = 0;
  return import("../../../server/session/registry.js");
}

// Matched on the exact BASENAME, not endsWith: "unplaced-sessions.json" ends with
// "placed-sessions.json", so a suffix match reads both logs as one and every assertion about the
// placed log silently counts the unplaced one too.
const loggedTo = (name: string) =>
  appended
    .filter((a) => mockedFileName(a.file) === name)
    .map((a) => a.data)
    .join("");

beforeEach(() => {
  vi.clearAllMocks();
  readBack = {};
});

describe("unplaced sessions", () => {
  it("remembers where it runs, for a restart before any cell has attached", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A, "claude", true, "/repo");
    registry.markUnplacedSession(B, "shell", true, "/jobs");
    await vi.waitFor(() => expect(loggedTo("dev-terminal-cwds.json")).toContain("/jobs"));
    readBack = { "dev-terminal-cwds.json": loggedTo("dev-terminal-cwds.json") };
    const restarted = await freshRegistry();
    await restarted.devTerminalCwdsHydrated;
    expect([restarted.sessionCwd(A), restarted.sessionCwd(B)]).toEqual(["/repo", "/jobs"]);
    expect(restarted.devTerminalSessions.has(A)).toBe(false);
  });

  it("takes its directory also when a stop had left only the mark, and leaves one that is known", async () => {
    readBack = { "unplaced-sessions.json": `${A}\n${B}`, "dev-terminal-cwds.json": "" };
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.devTerminalCwdsHydrated]);
    registry.markUnplacedSession(A, "claude", true, "/wt/7");
    registry.markUnplacedSession(A, "claude", true, "/elsewhere");
    expect(registry.sessionCwd(A)).toBe("/wt/7");
  });

  it("lists a session the server spawned with nobody to place it", async () => {
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    registry.markUnplacedSession(A);
    expect(registry.unplacedSessionRows().map((r) => r.id)).toEqual([A]);
  });

  it("drops it once a cell has attached", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A);
    registry.markSessionPlaced(A);
    expect(registry.unplacedSessionRows().map((r) => r.id)).toEqual([]);
  });

  it("persists both facts, so neither is lost to a restart", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A);
    registry.markSessionPlaced(A);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("unplaced-sessions.json")).toContain(A);
    expect(loggedTo("placed-sessions.json")).toContain(A);
  });

  it("does not hand back a session that was placed BEFORE this process started", async () => {
    // The append-only hazard: hydration reads the unplaced log as it was, including ids a later
    // line in the placed log has since answered. Replaying only the first would re-adopt, on every
    // load, every session any grid has ever taken.
    readBack = { "unplaced-sessions.json": `${A}\n${B}`, "placed-sessions.json": A };
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    expect(registry.unplacedSessionRows().map((r) => r.id)).toEqual([B]);
  });

  it("does not re-append an id it already holds", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A);
    registry.markUnplacedSession(A);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("unplaced-sessions.json").split(A).length - 1).toBe(1);
  });

  // Codex, on this PR. The id alone cannot reconnect a cell: adopting a codex session over
  // claude's endpoint attaches to the wrong agent, and the live PtyEntry that would have said so
  // is exactly what is missing in the case this marker exists for.
  it("remembers which agent the session runs, and survives with it", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A, "codex");
    registry.markUnplacedSession(B); // default
    expect(registry.unplacedSessionRows()).toEqual([
      { id: A, agent: "codex", reveal: true },
      { id: B, agent: "claude", reveal: true },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("unplaced-sessions.json")).toContain(`${A} codex`);
  });

  it("reads the agent back after a restart, and defaults a line written without one", async () => {
    // The second half is the upgrade case: a log written before the agent field existed holds
    // bare ids, and those sessions were all claude.
    readBack = { "unplaced-sessions.json": `${A} antigravity\n${B}` };
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    expect(registry.unplacedSessionRows()).toEqual([
      { id: A, agent: "antigravity", reveal: true },
      { id: B, agent: "claude", reveal: true },
    ]);
  });

  // #4046: a worker its coordinator starts with reveal: false keeps that through a restart, and the
  // word is written for it alone, so every other line keeps the two-word shape older servers read.
  it("writes noreveal for a session that asked not to be revealed, and only for it", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A, "codex", false);
    registry.markUnplacedSession(B, "claude");
    expect(registry.unplacedSessionRows()).toEqual([
      { id: A, agent: "codex", reveal: false },
      { id: B, agent: "claude", reveal: true },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("unplaced-sessions.json")).toBe(`\n${A} codex noreveal\n${B} claude`);
  });

  it("reads noreveal back after a restart, and any other third word as reveal", async () => {
    readBack = { "unplaced-sessions.json": `${A} codex noreveal\n${B} claude something` };
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    expect(registry.unplacedSessionRows()).toEqual([
      { id: A, agent: "codex", reveal: false },
      { id: B, agent: "claude", reveal: true },
    ]);
  });

  // Codex, on this PR. markSessionPlaced runs at ALL FOUR ws attach points, so a long-lived
  // session reconnecting — a reload, a network blip, a page switch in the grid — would append a
  // line every time. The log would then grow with ATTACH count rather than session count, and
  // /api/sessions/unplaced waits on hydrating it. Every other mark in the registry is already a
  // no-op once known; this one was not.
  it("appends the placed mark once, however many times a session reattaches", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession(A);
    for (let i = 0; i < 20; i++) registry.markSessionPlaced(A);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("placed-sessions.json").split(A).length - 1).toBe(1);
    expect(registry.unplacedSessionRows()).toEqual([]);
  });

  // What the phone may list (#1184). A session it started itself is in neither set the desktop
  // reads until a browser attaches, so without the unplaced half the phone could not find the work
  // it had just begun. The two halves must also never both hold one id, or one session would be
  // two rows.
  it("lets the phone list a session it started, until and after a cell takes it", async () => {
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    expect(registry.isPhoneListableSession(A)).toBe(false);

    registry.markUnplacedSession(A);
    expect(registry.isPhoneListableSession(A)).toBe(true);
    expect(registry.unplacedSessionRows().map((r) => r.id)).toEqual([A]);

    // The attach clears the unplaced mark AND records the cell, so the answer stays true across
    // the handover rather than blinking off between the two writes.
    registry.markSessionPlaced(A);
    registry.markDevTerminalSession(A);
    expect(registry.isPhoneListableSession(A)).toBe(true);
    expect(registry.unplacedSessionRows()).toEqual([]);
  });

  it("does not list a tmux shell that was never a cell and nobody spawned for one", async () => {
    const registry = await freshRegistry();
    await Promise.all([registry.unplacedSessionsHydrated, registry.placedSessionsHydrated]);
    expect(registry.isPhoneListableSession(B)).toBe(false);
  });

  it("ignores an id that is not a session id", async () => {
    const registry = await freshRegistry();
    registry.markUnplacedSession("../etc/passwd");
    registry.markSessionPlaced("../etc/passwd");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loggedTo("unplaced-sessions.json")).not.toContain("passwd");
    expect(registry.unplacedSessionRows().map((r) => r.id)).toEqual([]);
  });
});

describe("telling an open grid of a session without a cell", () => {
  it("is done once it is among them, for any agent, and once only", async () => {
    const registry = await freshRegistry();
    const { publishUnplacedOn } = await import("../../../server/session/unplaced-announce.js");
    const told: unknown[] = [];
    publishUnplacedOn((channel, data) => told.push([channel, data, registry.unplacedSessionRows().map(({ id }) => id)]));
    registry.markUnplacedSession(A, "codex", true, "/repo");
    registry.markUnplacedSession(A, "codex", true, "/repo");
    registry.markSessionPlaced(B);
    registry.markUnplacedSession(B, "copilot", true, "/repo");
    expect(told).toEqual([["session-unplaced", { sessionId: A }, [A]]]);
  });

  it("does not stop the mark when it fails", async () => {
    const registry = await freshRegistry();
    const { publishUnplacedOn } = await import("../../../server/session/unplaced-announce.js");
    publishUnplacedOn(() => {
      throw new Error("no pub/sub");
    });
    registry.markUnplacedSession(A);
    expect(registry.unplacedSessionRows().map(({ id }) => id)).toEqual([A]);
  });

  it("is wired in the server that has the pub/sub", async () => {
    const { readFileSync } = await vi.importActual<typeof import("node:fs")>("node:fs");
    const code = readFileSync(new URL("../../../server/index.ts", import.meta.url), "utf8").split("\n");
    expect(code).toContain("publishUnplacedOn((channel, data) => pubsub?.publish(channel, data));");
  });
});
