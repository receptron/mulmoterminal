// @vitest-environment node
// A session closed in the last wait before its terminal starts, at every endpoint that can resume (#4216): nothing is
// started, and the browser is told of the close.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { isRecord } from "../../../common/isRecord.js";
import { takeScratchHome } from "../../support/scratchHome.js";

const scratchHome = takeScratchHome("mt-close-while-preparing-");

// Run in the last wait of the endpoint under test, with the session the browser would be told of.
const lastWait = vi.hoisted(() => ({ run: (): void | Promise<void> => {} }));
const waited = vi.hoisted(() => async () => {
  await Promise.resolve();
  await lastWait.run();
  return [];
});
// Whether tmux still has the session asked for, so that the endpoint goes on with it under its own id.
const survivor = vi.hoisted(() => ({ is: false }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxAvailable: () => false,
  tmuxHasSession: () => survivor.is,
  tmuxHasSessionAsync: () => Promise.resolve(survivor.is),
}));
vi.mock("../../../server/infra/process/gui-mcp-registration.js", () => ({ registeredGuiMcpGroups: waited, groupsForDirectoryConfig: waited }));
vi.mock("../../../server/session/credentials/worktree-session-limit.js", () => ({
  claimLaunch: () => ({ release: () => {}, contended: false }),
  worktreeOccupancy: () => Promise.resolve({ isWorktree: false, session: null }),
}));
// The launcher waits for nothing of its own after this one.
const reserving = vi.hoisted(() => ({ run: (): void => {} }));
vi.mock("../../../server/config/worktree/worktree-env.js", () => ({
  ensureWorktreeEnv: async () => {
    reserving.run();
    return {};
  },
  reservedWorktreeEnv: () => ({}),
}));

const { mountTerminalWebSockets } = await import("../../../server/routes/ws-routes.js");
const { closedSessionsHydrated, forgetSessionClosed, isSessionClosed, rememberSessionEnded } = await import("../../../server/session/closed-sessions.js");
await closedSessionsHydrated;

const S = "5e55105e-0000-4000-8000-000000000001";
const started: string[] = [];
let onStart = (): void => {};
const spawn = (name: string) => () => {
  started.push(name);
  onStart();
  return { term: { pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() }, active: false };
};
const server = createServer();
mountTerminalWebSockets({
  servers: [server],
  isAllowedOrigin: () => true,
  spawnClaudePty: spawn("claude"),
  spawnCodexPty: spawn("codex"),
  spawnAntigravityPty: spawn("antigravity"),
  spawnGrokPty: spawn("grok"),
  spawnMusePty: spawn("muse"),
  spawnCopilotPty: spawn("copilot"),
  spawnCursorPty: spawn("cursor"),
  spawnLauncherPty: spawn("launch"),
  resolveLauncher: () => null,
  handleClientFrame: vi.fn(),
  handleClientClose: vi.fn(),
} as never);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
afterAll(() => {
  server.close();
  scratchHome.release();
});

/** The frames of one connection, until the server closes it or has started the terminal. */
const framesOf = (path: string, says: Record<string, string>, onFrame?: (frame: unknown, ws: WebSocket) => void): Promise<unknown[]> =>
  new Promise((resolve, reject) => {
    const address = server.address();
    if (address === null || typeof address === "string") return reject(new Error("no port"));
    const ws = new WebSocket(
      `ws://127.0.0.1:${address.port}${path}?${new URLSearchParams({ cwd: scratchHome.path, gui: "0", shell: "1", session: S, ...says })}`,
    );
    const frames: unknown[] = [];
    ws.on("message", (raw) => {
      frames.push(JSON.parse(String(raw)));
      onFrame?.(frames.at(-1), ws);
    });
    const connected = new Promise((done) => ws.on("open", done));
    onStart = () => void connected.then(() => setImmediate(() => ws.close()));
    ws.on("close", () => resolve(frames));
    ws.on("error", reject);
  });

const ENDPOINTS = [
  { kind: "claude", path: "/ws" },
  { kind: "launch", path: "/ws/launch" },
  { kind: "codex", path: "/ws/codex" },
  { kind: "antigravity", path: "/ws/antigravity" },
  { kind: "grok", path: "/ws/grok" },
  { kind: "muse", path: "/ws/muse" },
  { kind: "copilot", path: "/ws/copilot" },
  { kind: "cursor", path: "/ws/cursor" },
];

describe.each(ENDPOINTS)("$path", ({ kind, path }) => {
  beforeEach(() => {
    started.length = 0;
    survivor.is = false;
    forgetSessionClosed(S);
    lastWait.run = () => {};
    reserving.run = () => {};
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  it.each(["continues", "opening"])("starts nothing for a session closed in its last wait, and says so, to one that says %s", async (param) => {
    const says = { [param]: param === "opening" ? randomUUID() : "1" };
    const at = kind === "launch" ? reserving : lastWait;
    const close = vi.fn(() => rememberSessionEnded(S));
    at.run = close;
    expect((await framesOf(path, says)).at(-1)).toEqual({ type: "closed" });
    expect(isSessionClosed(S)).toBe(true);
    expect(close).toHaveBeenCalled();
    expect(started).toEqual([]);
  });

  // A shell that is gone gets another session, and the page may have been told of that one: it asks for it next.
  it("starts nothing either for the session it was to start in place of the closed one", async () => {
    const at = kind === "launch" ? reserving : lastWait;
    at.run = () => rememberSessionEnded(S);
    const told = (await framesOf(path, { continues: "1" })).flatMap((frame) => (isRecord(frame) && typeof frame.id === "string" ? [frame.id] : []));
    at.run = () => {};
    const next = await Promise.all(told.map((session) => framesOf(path, { continues: "1", session })));
    expect(next).toEqual(told.map(() => [{ type: "closed" }]));
    expect(started).toEqual([]);
  });

  // The launcher waits for nothing once the page has been told.
  it.skipIf(kind === "launch").each(["still there", "gone"])(
    "starts nothing for that one while the first connection is being prepared, its page %s",
    async (page) => {
      let release = (): void => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      lastWait.run = () => held;
      const next = new Promise<unknown[]>((resolve, reject) => {
        const reload = (frame: unknown, ws: WebSocket): void => {
          if (!isRecord(frame) || typeof frame.id !== "string") return;
          rememberSessionEnded(S);
          if (page === "gone") ws.terminate();
          framesOf(path, { continues: "1", session: frame.id }).then(resolve, reject);
        };
        void framesOf(path, { continues: "1" }, reload).catch(reject);
      });
      expect(await next).toEqual([{ type: "closed" }]);
      release();
      await new Promise((resolve) => setImmediate(resolve));
      expect(started).toEqual([]);
    },
  );

  // The page takes its opening for done once it has the session: its next connection goes on with it.
  it("has taken an earlier close back before the start, for one the user opens", async () => {
    rememberSessionEnded(S);
    survivor.is = true;
    const closedInTheWait: boolean[] = [];
    lastWait.run = () => void closedInTheWait.push(isSessionClosed(S));
    await framesOf(path, { opening: randomUUID() });
    // The launcher has no such wait. No terminal is registered here, so the start itself takes nothing back.
    if (kind !== "launch") expect(closedInTheWait.at(-1)).toBe(false);
    expect(isSessionClosed(S)).toBe(false);
    expect(started).toEqual([kind]);
  });

  // It does not know `closed`, and would connect again after one.
  it("starts it for an older page all the same", async () => {
    const at = kind === "launch" ? reserving : lastWait;
    at.run = () => rememberSessionEnded(S);
    expect(await framesOf(path, {})).toMatchObject([{ type: "session" }]);
    expect(started).toEqual([kind]);
  });

  it("starts one that is not closed", async () => {
    expect(await framesOf(path, { opening: randomUUID() })).toMatchObject([{ type: "session" }]);
    expect(started).toEqual([kind]);
  });
});
