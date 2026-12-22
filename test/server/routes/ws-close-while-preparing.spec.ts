// @vitest-environment node
// A session closed in the last wait before its terminal starts, at every endpoint that can resume (#4216): nothing is
// started, and the browser is told of the close and of no session.
import { createServer } from "node:http";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { isRecord } from "../../../common/isRecord.js";
import { takeScratchHome } from "../../support/scratchHome.js";

const scratchHome = takeScratchHome("mt-close-while-preparing-");

// Run in the last wait of the endpoint under test, with the session the browser would be told of.
const lastWait = vi.hoisted(() => ({ run: (): void => {} }));
const waited = vi.hoisted(() => async () => {
  await Promise.resolve();
  lastWait.run();
  return [];
});
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxAvailable: () => false,
  tmuxHasSession: () => false,
  tmuxHasSessionAsync: () => Promise.resolve(false),
}));
vi.mock("../../../server/infra/process/gui-mcp-registration.js", () => ({ registeredGuiMcpGroups: waited, groupsForDirectoryConfig: waited }));
vi.mock("../../../server/session/credentials/worktree-session-limit.js", () => ({
  claimLaunch: () => ({ release: () => {}, contended: false }),
  worktreeOccupancy: () => Promise.resolve({ isWorktree: false, session: null }),
}));
// The launcher waits for nothing after this one.
const reserving = vi.hoisted(() => ({ run: (): void => {} }));
vi.mock("../../../server/config/worktree/worktree-env.js", () => ({
  ensureWorktreeEnv: async () => {
    reserving.run();
    return {};
  },
  reservedWorktreeEnv: () => ({}),
}));

const { mountTerminalWebSockets } = await import("../../../server/routes/ws-routes.js");
const { closeMark, closedSessionsHydrated, closesSoFar, rememberSessionEnded } = await import("../../../server/session/closed-sessions.js");
await closedSessionsHydrated;

const S = "5e55105e-0000-4000-8000-000000000001";
const started: string[] = [];
const spawn = (name: string) => () => {
  started.push(name);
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

/** The frames of one connection, until the server closes it or has told it of a session. */
const framesOf = (path: string): Promise<unknown[]> =>
  new Promise((resolve, reject) => {
    const address = server.address();
    if (address === null || typeof address === "string") return reject(new Error("no port"));
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}${path}?${new URLSearchParams({ cwd: scratchHome.path, gui: "0", shell: "1", session: S })}`);
    const frames: unknown[] = [];
    ws.on("message", (raw) => {
      const frame: unknown = JSON.parse(String(raw));
      frames.push(frame);
      if (isRecord(frame) && frame.type === "session") ws.close();
    });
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
    lastWait.run = () => {};
    reserving.run = () => {};
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  it("starts nothing for a session closed in its last wait, and names no session", async () => {
    const at = kind === "launch" ? reserving : lastWait;
    const close = vi.fn(() => rememberSessionEnded(S));
    at.run = close;
    expect(await framesOf(path)).toEqual([{ type: "closed" }]);
    expect(close).toHaveBeenCalled();
    expect(started).toEqual([]);
  });

  it("starts one that is not closed, naming it with the last close there was", async () => {
    const [first] = await framesOf(path);
    expect(first).toMatchObject({ type: "session", closes: closeMark(closesSoFar()) });
    expect(started).toEqual([kind]);
  });
});
