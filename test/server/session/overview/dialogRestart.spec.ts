// @vitest-environment node
// A dialog through the real hook route, the real activity file and a server started again on it (#4225).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, describe, expect, it, vi } from "vitest";
import { jsonPost, routeCall } from "../../../helpers/routeCall";
import { takeScratchHome } from "../../../support/scratchHome";

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb98";
const MENU = " Do you want to proceed?\n ❯ 1. Yes\n   2. No";

vi.mock("../../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<typeof import("../../../../server/infra/process/tmux.js")>()),
  tmuxHeldSessionIdsAsync: async () => [ID],
  tmuxAvailable: () => true,
  tmuxClearStartupMark: async () => undefined,
}));

// Before the registry is loaded: it fixes ~/.mulmoterminal at import.
const home = takeScratchHome("overview-restart-");
afterAll(() => home.release());

/** A server process: its own module registry, over whatever the last one left on disk. */
async function boot() {
  vi.resetModules();
  const registry = await import("../../../../server/session/registry.js");
  const { mountHookRoute } = await import("../../../../server/routes/hook-routes.js");
  const { observeSessions } = await import("../../../../server/session/overview/observeSessions.js");
  const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
  await registry.activityStateHydrated;
  const app = express();
  app.use(express.json());
  const unused = new Proxy({ uiPort: "1" }, { get: (known, key) => (key === "uiPort" ? known.uiPort : async () => undefined) });
  mountHookRoute(app, unused as unknown as Parameters<typeof mountHookRoute>[1]);
  const call = routeCall(app);
  return {
    registry,
    attach: () => registry.ptys.set(ID, { agent: "claude", cwd: "/w", active: true } as NonNullable<ReturnType<typeof registry.ptys.get>>),
    hook: async (body: Record<string, unknown>) => {
      expect((await call("/api/hook", jsonPost({ session_id: ID, cwd: "/w", ...body }))).status).toBe(200);
      await whenSessionStatePersisted();
    },
    adoptable: async (): Promise<unknown> => {
      const { mountSessionRoutes } = await import("../../../../server/routes/session-routes.js");
      mountSessionRoutes(app, { freshenRosterTitle: () => {}, publishActivity: () => {}, agentOfSession: () => null });
      return (await call("/api/sessions/unplaced")).body;
    },
    directory: async (): Promise<string | undefined> => {
      const seen = await observeSessions({ callsOf: async () => [], screenOf: async () => MENU, asked: async () => [] });
      return seen.find(({ session }) => session === ID)?.cwd;
    },
    blocked: async (): Promise<boolean | undefined> => {
      const seen = await observeSessions({ callsOf: async () => [], screenOf: async () => MENU, asked: async () => [] });
      return seen.find(({ session }) => session === ID)?.blocked;
    },
  };
}

// Loads and transforms everything here, where no test is billed for it.
await boot();

const ASKS = { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "rm x" } };
const RUNS = { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "rm x" } };

describe("a permission asked in the terminal being viewed, which raises no unread mark", () => {
  it("is waited on over two restarts, and ended by a hook that arrives before anything attaches", async () => {
    const first = await boot();
    first.attach();
    await first.hook(ASKS);
    expect(first.registry.activity.get(ID)?.waiting).toBeUndefined();
    expect(await first.blocked()).toBe(true);
    expect(await (await boot()).blocked()).toBe(true);
    const third = await boot();
    expect(await third.blocked()).toBe(true);
    await third.hook(RUNS);
    expect(await third.blocked()).toBe(false);
    expect(await (await boot()).blocked()).not.toBe(true);
  });

  it("is heard while nothing is attached and nothing else is known of the session", async () => {
    const server = await boot();
    server.registry.activity.delete(ID);
    await server.hook({ ...ASKS, agent_id: "sub" });
    await server.hook({ ...RUNS, tool_input: { command: "ls" } });
    expect(await server.blocked()).toBe(true);
    expect(await (await boot()).blocked()).toBe(true);
  });
});

describe("a session the server started, which no cell has shown yet", () => {
  it("keeps its directory over a restart, for its project and for the cell that takes it", async () => {
    const first = await boot();
    const directory = fs.mkdtempSync(path.join(os.homedir(), "repo-"));
    first.registry.ptys.set(ID, { agent: "claude", cwd: directory, active: true } as NonNullable<ReturnType<typeof first.registry.ptys.get>>);
    first.registry.markUnplacedSession(ID, "claude", true, directory);
    await first.hook(ASKS);
    const second = await boot();
    expect(await second.directory()).toBe(directory);
    expect(await second.adoptable()).toEqual({ sessions: [{ id: ID, agent: "claude", cwd: directory, reveal: true }] });
  });
});
