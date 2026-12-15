// @vitest-environment node
//
// Cursor's bridge is started on a curated environment, so what it may serve a session is RECORDED
// here at spawn, as muse's is. A directory lookup that failed arrives as null and entitles the
// session to nothing; the shared `.cursor/mcp.json` is the route's business, not this spawner's.
import { describe, it, expect, vi, beforeEach } from "vitest";

const ID = "11111111-2222-4333-8444-555555555555";
const CWD = "/home/me/project";

let reattaching = false;
const started: string[] = [];

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({ ptyWouldReattach: () => reattaching }));
vi.mock("../../../../../server/session/pty/agent-pty-start.js", () => ({
  startAgentPty: (start: { sessionId: string }) => {
    started.push(start.sessionId);
    return { entry: {}, spawnedAtMs: 0 };
  },
}));
vi.mock("../../../../../server/session/pty/pty-relay.js", () => ({ wireAgentPtyRelay: vi.fn() }));
vi.mock("../../../../../server/agents/cursor/cursor-hooks-file.js", () => ({ syncCursorHooksFile: vi.fn() }));

const rememberEntitledToolGroups = vi.fn();
let recorded: readonly string[] = [];
vi.mock("../../../../../server/session/bridge-session.js", () => ({
  rememberEntitledToolGroups: (id: string, groups: readonly string[]) => rememberEntitledToolGroups(id, groups),
  entitledToolGroups: () => recorded,
}));

const { createCursorSpawner } = await import("../../../../../server/session/spawn/agents/spawn-cursor.js");

const deps = { cursorBin: "cursor-agent", cursorModel: null } as unknown as Parameters<typeof createCursorSpawner>[0];
const spawn = (groups: readonly ("render" | "media")[] | null) => createCursorSpawner(deps).spawnCursorPty(ID, null, null, CWD, { mcpGroups: groups });

describe("spawnCursorPty and the session's entitlement", () => {
  beforeEach(() => {
    reattaching = false;
    recorded = [];
    started.length = 0;
    rememberEntitledToolGroups.mockClear();
  });

  it("records the directory's groups against the session it starts", () => {
    spawn(["render"]);
    expect(rememberEntitledToolGroups).toHaveBeenCalledWith(ID, ["render"]);
    expect(started).toEqual([ID]);
  });

  it("records no groups, and still starts, when the directory's groups could not be read", () => {
    spawn(null);
    expect(rememberEntitledToolGroups).toHaveBeenCalledWith(ID, []);
    expect(started).toEqual([ID]);
  });
});
