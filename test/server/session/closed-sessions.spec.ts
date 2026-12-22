// @vitest-environment node
// What of a closed session outlives the server (#4216): a close somebody asked for, not an agent's own ending.
import { randomUUID } from "node:crypto";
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
await fs.writeFile(LOG, `\n${CLOSED_BEFORE} closed\n${REOPENED_AT_START} closed`);
afterAll(() => scratchHome.release());

/** A server that starts: the module read anew, over what is on disk. */
const startServer = async () => {
  vi.resetModules();
  const [closed, drain] = await Promise.all([import("../../../server/session/closed-sessions.js"), import("../../../server/session/reaping/persist-drain.js")]);
  return { ...closed, ...drain };
};
type Server = Awaited<ReturnType<typeof startServer>>;
/** One that is still reading the log, until `finish` lets it have the answer. */
const startReading = async (answer: () => Promise<string>) => {
  let finish: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (finish = resolve));
  vi.spyOn(fs, "readFile").mockImplementationOnce(() => held.then(answer));
  return { starting: await startServer(), finish };
};
const isClosed = (server: Server, id: string): boolean => server.isSessionClosed(id);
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
    expect(isClosed(starting, REOPENED_AT_START)).toBe(false);
    await starting.closedSessionsHydrated;
    expect(isClosed(starting, REOPENED_AT_START)).toBe(false);
    expect(isClosed(starting, CLOSED_BEFORE)).toBe(true);
    await stop(starting);
    const log = await fs.readFile(LOG, "utf8");
    expect(log).toContain(`\n${REOPENED_AT_START} opened`);
  });

  // Opened again and ended by itself, all before the log was read: a restart must bring its cell back.
  it("keeps the order of what happens before the log is read", async () => {
    const first = await startServer();
    first.rememberSessionClosed(S);
    await stop(first);
    const starting = await startServer();
    starting.forgetSessionClosed(S);
    starting.rememberSessionEnded(S);
    await starting.closedSessionsHydrated;
    expect(isClosed(starting, S)).toBe(true);
    await stop(starting);
    const reopened = await startServer();
    await reopened.closedSessionsHydrated;
    expect(isClosed(reopened, S)).toBe(false);
    const again = await startServer();
    again.forgetSessionClosed(S);
    again.rememberSessionClosed(S);
    await again.closedSessionsHydrated;
    await stop(again);
    const last = await startServer();
    await last.closedSessionsHydrated;
    expect(isClosed(last, S)).toBe(true);
  });

  it("writes nothing for an agent's own ending, nor when that session runs again", async () => {
    const before = await fs.readFile(LOG, "utf8");
    server.rememberSessionEnded(NEVER_CLOSED);
    server.forgetSessionClosed(NEVER_CLOSED);
    expect(isClosed(server, NEVER_CLOSED)).toBe(false);
    await stop(server);
    expect(await fs.readFile(LOG, "utf8")).toBe(before);
  });

  it("still knows a requested close when the agent's own ending is reported after it", async () => {
    server.rememberSessionClosed(S);
    server.rememberSessionEnded(S);
    server.forgetSessionClosed(S);
    await stop(server);
    const next = await startServer();
    await next.closedSessionsHydrated;
    expect(isClosed(next, S)).toBe(false);
  });

  it("numbers the closes as they come, whichever kind, and keeps a session's last number when it runs again", async () => {
    expect([server.closesSoFar(), server.lastCloseOf(S)]).toEqual([0, 0]);
    server.rememberSessionClosed(S);
    server.rememberSessionEnded(CLOSED_BEFORE);
    server.rememberSessionEnded(S);
    server.forgetSessionClosed(S);
    expect([server.closesSoFar(), server.lastCloseOf(S), server.lastCloseOf(CLOSED_BEFORE), server.lastCloseOf(NEVER_CLOSED)]).toEqual([3, 3, 2, 0]);
    await stop(server);
  });

  // Counted from when the opening is first heard of: a retry of it is the same opening (#4216).
  it("sets a close against the opening it came after, and not against a later one", async () => {
    server.rememberSessionEnded(S);
    expect(server.closedSinceOpening(S, "first")).toBe(false);
    expect(server.closedSinceOpening(S, "first")).toBe(false);
    server.rememberSessionEnded(CLOSED_BEFORE);
    expect(server.closedSinceOpening(S, "first")).toBe(false);
    server.rememberSessionEnded(S);
    expect(server.closedSinceOpening(S, "first")).toBe(true);
    expect(server.closedSinceOpening(S, "second")).toBe(false);
    await stop(server);
  });

  it("goes on writing after a write that failed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(fs, "appendFile").mockRejectedValueOnce(new Error("disk full"));
    server.rememberSessionClosed(NEVER_CLOSED);
    server.rememberSessionClosed(S);
    await stop(server);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("disk full"));
    const log = await fs.readFile(LOG, "utf8");
    expect(log).toContain(`\n${S} closed`);
    expect(log).not.toContain(NEVER_CLOSED);
    vi.restoreAllMocks();
  });

  // It cannot tell then whether the log has a close to take back, so it takes one back in any case.
  it.each([
    { name: "a log that could not be read", fail: () => vi.spyOn(fs, "readFile").mockRejectedValueOnce(new Error("busy")), start: true },
    { name: "a line that could not be written", fail: () => vi.spyOn(fs, "appendFile").mockRejectedValueOnce(new Error("disk full")), start: false },
  ])("takes back an earlier close after $name", async ({ fail, start }) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rememberSessionClosed(S);
    await stop(server);
    if (start) fail();
    const next = await startServer();
    await next.closedSessionsHydrated;
    if (!start) {
      fail();
      next.forgetSessionClosed(S);
      await stop(next);
    }
    next.forgetSessionClosed(S);
    await stop(next);
    vi.restoreAllMocks();
    const last = await startServer();
    await last.closedSessionsHydrated;
    expect(isClosed(last, S)).toBe(false);
  });

  // The close is in the log, the session is opened before that is read, and the line saying so is lost.
  it("takes the close back at the next start when the line was lost as the log was being read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rememberSessionClosed(S);
    await stop(server);
    vi.spyOn(fs, "appendFile").mockRejectedValueOnce(new Error("disk full"));
    const next = await startServer();
    next.forgetSessionClosed(S);
    await stop(next);
    next.forgetSessionClosed(S);
    await stop(next);
    vi.restoreAllMocks();
    const last = await startServer();
    await last.closedSessionsHydrated;
    expect(isClosed(last, S)).toBe(false);
  });

  it("writes nothing for a session the log does not have, opened as it is being read", async () => {
    const before = await fs.readFile(LOG, "utf8");
    const starting = await startServer();
    starting.forgetSessionClosed(NEVER_CLOSED);
    await stop(starting);
    expect(await fs.readFile(LOG, "utf8")).toBe(before);
  });

  it.each([
    { name: "takes back what was opened before the log turned out unreadable", answer: () => Promise.reject(new Error("busy")), closeAgain: false },
    { name: "takes back what was opened before the log was read", answer: () => Promise.resolve(`${S} closed\n`), closeAgain: false },
    { name: "keeps a close that came after that opening", answer: () => Promise.resolve(`${S} closed\n`), closeAgain: true },
  ])("$name", async ({ answer, closeAgain }) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.rememberSessionClosed(S);
    await stop(server);
    const { starting, finish } = await startReading(answer);
    starting.forgetSessionClosed(S);
    if (closeAgain) starting.rememberSessionClosed(S);
    finish();
    await stop(starting);
    vi.restoreAllMocks();
    const last = await startServer();
    await last.closedSessionsHydrated;
    expect(isClosed(last, S)).toBe(closeAgain);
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

  // Told of in place of another, and not started yet. It goes with that one, and is known after a restart as that one is.
  it.each([
    { how: "asked for", close: "rememberSessionClosed" as const, after: true },
    { how: "by itself", close: "rememberSessionEnded" as const, after: false },
  ])("closes a stand-in, and the one standing in for that, with a session closed $how", async ({ close, after }) => {
    const [id, standIn, next, other] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const server = await startServer();
    server.rememberStandIn(standIn, id);
    server.rememberStandIn(next, standIn);
    server.rememberStandIn(other, randomUUID());
    server[close](id);
    // Opened again before anything asks about the stand-in, which does not open that one.
    server.forgetSessionClosed(id);
    expect([standIn, next, other].map((each) => isClosed(server, each))).toEqual([true, true, false]);
    expect(server.lastCloseOf(standIn)).toBeGreaterThan(server.lastCloseOf(id));
    await stop(server);
    const later = await startServer();
    await later.closedSessionsHydrated;
    expect([id, standIn, next].map((each) => isClosed(later, each))).toEqual([false, after, after]);
  });

  // Closed itself, and opened again as another session: a later close of the first one is not about that.
  it.each(["rememberSessionClosed" as const, "rememberSessionEnded" as const])("unties a stand-in by its own close (%s)", async (close) => {
    const [id, standIn, next] = [randomUUID(), randomUUID(), randomUUID()];
    const server = await startServer();
    server.rememberStandIn(standIn, id);
    server[close](standIn);
    server.rememberStandIn(next, standIn);
    server.rememberSessionClosed(id);
    expect(isClosed(server, next)).toBe(false);
    server[close](standIn);
    expect(isClosed(server, next)).toBe(true);
    await stop(server);
  });

  it("leaves a stand-in that has started, and one that stands in for itself in a ring ends", async () => {
    const [id, standIn] = [randomUUID(), randomUUID()];
    const server = await startServer();
    server.rememberStandIn(standIn, id);
    server.forgetSessionClosed(standIn);
    server.rememberSessionEnded(id);
    expect(isClosed(server, standIn)).toBe(false);
    server.rememberStandIn(standIn, id);
    server.rememberStandIn(id, standIn);
    server.rememberSessionEnded(id);
    expect(isClosed(server, standIn)).toBe(true);
    await stop(server);
  });
});
