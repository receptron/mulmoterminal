// @vitest-environment node
// #4280. A page whose launcher list is older than the server's must not run another command than its label says.
import { createServer } from "node:http";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { takeScratchHome } from "../../support/scratchHome.js";

const scratchHome = takeScratchHome("mt-launch-label-");
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxAvailable: () => false,
  tmuxHasSession: () => false,
  tmuxHasSessionAsync: () => Promise.resolve(false),
}));
vi.mock("../../../server/config/worktree/worktree-env.js", () => ({ ensureWorktreeEnv: async () => ({}), reservedWorktreeEnv: () => ({}) }));

const { mountTerminalWebSockets } = await import("../../../server/routes/ws-routes.js");
const { launcherFor } = await import("../../../server/session/spawn/shell-command.js");

const LAUNCHERS = [
  { label: "B", command: "run-b" },
  { label: "R & D", command: "run-rd" },
];
const started: unknown[] = [];
const server = createServer();
mountTerminalWebSockets({
  servers: [server],
  isAllowedOrigin: () => true,
  spawnLauncherPty: (_id: string, ws: { close: () => void }, target: unknown) => {
    started.push(target);
    setImmediate(() => ws.close());
    return { term: { pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() }, active: false };
  },
  resolveLauncher: (index: number, label: string | null) => launcherFor(LAUNCHERS, index, label),
  handleClientFrame: vi.fn(),
  handleClientClose: vi.fn(),
} as never);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
afterAll(async () => {
  server.close();
  // What is remembered of a started session is written after the answer, and can land during the removal.
  await vi.waitFor(() => scratchHome.release());
});
beforeEach(() => {
  started.length = 0;
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

const framesOf = (asked: Record<string, string>): Promise<string> =>
  new Promise((resolve, reject) => {
    const address = server.address();
    if (address === null || typeof address === "string") return reject(new Error("no port"));
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws/launch?${new URLSearchParams({ cwd: scratchHome.path, ...asked })}`);
    const frames: string[] = [];
    ws.on("message", (raw) => frames.push(String(raw)));
    ws.on("close", () => resolve(frames.join("\n")));
    ws.on("error", reject);
  });

it.each([
  { name: "by its label, at another position now", asked: { launcher: "0", label: '"R & D"' }, command: "run-rd" },
  { name: "by its position, for a page too old to send the label", asked: { launcher: "0" }, command: "run-b" },
])("starts the launcher $name", async ({ asked, command }) => {
  await framesOf(asked);
  expect(started).toEqual([{ kind: "command", command }]);
});

it.each(['"A"', "B", "", "null"])("starts nothing for one that is gone or cannot be read, and says so: %s", async (label) => {
  expect(await framesOf({ launcher: "0", label })).toContain("Launcher not found");
  expect(started).toEqual([]);
});
