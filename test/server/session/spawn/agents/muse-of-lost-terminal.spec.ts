// @vitest-environment node
// Until when a muse's conversation is looked for (#4329): past the loss of the terminal here, not past a close or a new one.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { MuseWatch } from "../../../../../server/agents/muse/muse-watch.js";
import { takeScratchHome } from "../../../../support/scratchHome.js";

interface Look {
  watch: MuseWatch;
  answer: (id: string | null) => void;
}
const looks = vi.hoisted(() => [] as Look[]);
const spawned = vi.hoisted(() => ({ reattached: false, onStart: () => {} }) as { reattached: boolean; onStart: () => unknown });
const argvs = vi.hoisted(() => [] as string[][]);
const exits = vi.hoisted(() => [] as (() => void)[]);
const remembered = vi.hoisted(() => [] as unknown[][]);
const asked = vi.hoisted(() => [] as unknown[][]);

const scratch = takeScratchHome("mt-lost-muse-");
afterAll(() => scratch.release());

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: (_id: string, _file: string, args: string[]) => {
    argvs.push(args);
    spawned.onStart();
    const onExit = (heard: (exit: object) => void) => exits.push(() => heard({ exitCode: 0, signal: 9 }));
    return { term: { pid: 1, onData: () => ({ dispose: () => {} }), onExit, write: () => {} }, tmux: true, reattached: spawned.reattached };
  },
  ptyWouldReattach: () => false,
}));
vi.mock("../../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHasSession: () => true,
  tmuxTakePaneExitRecord: () => null,
}));
vi.mock("../../../../../server/agents/muse/muse-mcp.js", () => ({ syncMuseMcpPlugin: () => {}, musePluginEnv: () => ({}) }));
vi.mock("../../../../../server/agents/muse/muse-session.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  snapshotMuseSessions: async () => new Set(),
}));
vi.mock("../../../../../server/agents/muse/muse-watch.js", () => ({
  watchForMuseSession: (_cwd: string, _before: unknown, watch: MuseWatch) => new Promise((answer) => looks.push({ watch, answer })),
}));
vi.mock("../../../../../server/session/spawn/agents/muse-starter.js", () => ({
  startedByOwn: async (...question: unknown[]) => {
    asked.push(question);
    return null;
  },
}));
vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rememberMuseSession: (...record: unknown[]) => remembered.push(record),
}));

const { ptys, museConversations } = await import("../../../../../server/session/registry.js");
const { createMuseSpawner } = await import("../../../../../server/session/spawn/agents/spawn-muse.js");

const DIR = "/w";
const FOUND = "11723809-6245-4649-a089-d243228ab19b";
const deps = { museBin: "muse", museModel: null, outputBufferLimit: 10, reap: (id: string) => ptys.delete(id), publishActivity: () => {} } as never;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const start = async (id: string) => {
  const entry = createMuseSpawner(deps).spawnMusePty(id, null, null, DIR, { mcpGroups: [] });
  await settle();
  return { entry, look: looks.at(-1) as Look, exit: exits.at(-1) as () => void };
};

beforeEach(() => {
  vi.restoreAllMocks();
  ptys.clear();
  Object.assign(spawned, { reattached: false, onStart: () => {} });
  [looks, exits, remembered, asked].forEach((list) => (list.length = 0));
});

it("asks of its own terminal, and says that it is open", async () => {
  const id = randomUUID();
  const { entry, look } = await start(id);
  expect([look.watch.isCancelled(), look.watch.hasTerminal(), look.watch.canTellStarter]).toEqual([false, true, process.platform !== "win32"]);
  await look.watch.startedByOwn();
  expect(asked).toEqual([[id, entry]]);
});

it("goes on for a terminal that is lost, without guessing, and records what it finds", async () => {
  const id = randomUUID();
  const { look, exit } = await start(id);
  exit();
  expect(ptys.has(id)).toBe(false);
  expect([look.watch.isCancelled(), look.watch.hasTerminal()]).toEqual([false, false]);
  look.answer(FOUND);
  await settle();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
});

it("ends with a close", async () => {
  const id = randomUUID();
  const { look } = await start(id);
  ptys.delete(id);
  expect(look.watch.isCancelled()).toBe(true);
});

it("ends once the session has another terminal, lost before or not", async () => {
  const id = randomUUID();
  const first = await start(id);
  first.exit();
  const second = await start(id);
  expect([first.look.watch.isCancelled(), second.look.watch.isCancelled()]).toEqual([true, false]);
  await start(id);
  expect(second.look.watch.isCancelled()).toBe(true);
});

it("does not look again for a session whose conversation was found since the caller asked", async () => {
  const id = randomUUID();
  vi.spyOn(museConversations, "get").mockReturnValue({ sessionId: id, conversationId: FOUND, cwd: DIR, startedAt: 1 });
  await start(id);
  expect(looks).toEqual([]);
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  expect(argvs.at(-1)).toContain(FOUND);
});

it.each([
  ["a muse just started", false, 0, false],
  ["a muse that was running", true, 0, true],
  ["a snapshot that came late, as the start took long", false, 2000, true],
])("says whether an earlier session may be its own: %s", async (_name, reattached, lateMs, expected) => {
  spawned.reattached = reattached;
  const now = Date.now();
  spawned.onStart = () => vi.spyOn(Date, "now").mockReturnValue(now + lateMs);
  vi.spyOn(Date, "now").mockReturnValue(now);
  const { look } = await start(randomUUID());
  expect(look.watch.mayOwnEarlier).toBe(expected);
});
