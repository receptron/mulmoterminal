// @vitest-environment node
// What of a closed session outlives the server (#4216): a close somebody asked for, not an agent's own ending.
import { promises as fs } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../support/scratchHome.js";

const CLOSED_BEFORE = "aaaaaaaa-0000-4000-8000-000000000001";
const REOPENED_AT_START = "bbbbbbbb-0000-4000-8000-000000000002";
const S = "cccccccc-0000-4000-8000-000000000003";
const NEVER_CLOSED = "dddddddd-0000-4000-8000-000000000004";

const scratchHome = takeScratchHome("mt-closed-sessions-");
const LOG = path.join(scratchHome.path, ".mulmoterminal", "closed-sessions.log");
await fs.mkdir(path.dirname(LOG), { recursive: true });
await fs.writeFile(LOG, `\n${CLOSED_BEFORE} 10\n${REOPENED_AT_START} 20`);
afterAll(() => scratchHome.release());

/** A server that starts: the module read anew, over what is on disk. */
const startServer = async () => {
  vi.resetModules();
  const [closed, rules, drain] = await Promise.all([
    import("../../../server/session/closed-sessions.js"),
    import("../../../server/session/closed-session-rules.js"),
    import("../../../server/session/reaping/persist-drain.js"),
  ]);
  return { ...closed, ...rules, ...drain };
};
type Server = Awaited<ReturnType<typeof startServer>>;
const isClosed = (server: Server, id: string): boolean => {
  const now = Date.now();
  return server.closedWhileHeld(server.sessionClosedAt(id), now, now);
};
const stop = (server: Server): Promise<unknown> => server.drainPersistQueues();

describe("the sessions a server closed", () => {
  let server: Server;
  beforeEach(async () => {
    server = await startServer();
    await server.closedSessionsHydrated;
  });

  it("still knows a requested close after a restart, until the session runs again", async () => {
    server.rememberSessionClosed(S);
    expect(isClosed(server, S)).toBe(true);
    await stop(server);
    const second = await startServer();
    await second.closedSessionsHydrated;
    expect(isClosed(second, S)).toBe(true);
    second.forgetSessionClosed(S);
    expect(isClosed(second, S)).toBe(false);
    await stop(second);
    const third = await startServer();
    await third.closedSessionsHydrated;
    expect(isClosed(third, S)).toBe(false);
  });

  // A machine shutting down can end every agent cleanly at once, and its cells must come back.
  it("knows an agent's own ending only as long as it runs", async () => {
    server.rememberSessionEnded(S);
    expect(isClosed(server, S)).toBe(true);
    await stop(server);
    const next = await startServer();
    await next.closedSessionsHydrated;
    expect(isClosed(next, S)).toBe(false);
  });

  it("writes nothing for a session that starts and was never closed", async () => {
    const before = await fs.readFile(LOG, "utf8");
    server.forgetSessionClosed(NEVER_CLOSED);
    await stop(server);
    expect(await fs.readFile(LOG, "utf8")).toBe(before);
  });

  it("takes what happens while the log is being read for newer than the log", async () => {
    const starting = await startServer();
    starting.forgetSessionClosed(REOPENED_AT_START);
    starting.forgetSessionClosed(NEVER_CLOSED);
    await starting.closedSessionsHydrated;
    expect(isClosed(starting, REOPENED_AT_START)).toBe(false);
    expect(isClosed(starting, CLOSED_BEFORE)).toBe(true);
    await stop(starting);
    const log = await fs.readFile(LOG, "utf8");
    expect(log).toContain(`\n${REOPENED_AT_START} 0`);
    expect(log).not.toContain(NEVER_CLOSED);
  });

  it("starts without a log, and says so when it cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const saved = await fs.readFile(LOG, "utf8");
    await fs.rm(LOG);
    const fresh = await startServer();
    await fresh.closedSessionsHydrated;
    expect(isClosed(fresh, CLOSED_BEFORE)).toBe(false);
    expect(error).not.toHaveBeenCalled();
    await fs.mkdir(LOG);
    const unreadable = await startServer();
    await unreadable.closedSessionsHydrated;
    expect(error).toHaveBeenCalledWith(expect.stringContaining(LOG));
    await fs.rmdir(LOG);
    await fs.writeFile(LOG, saved);
    error.mockRestore();
  });
});
