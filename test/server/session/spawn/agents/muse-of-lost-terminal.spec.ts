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
const snapshot = vi.hoisted(() => ({ answered: Promise.resolve() }));
const argvs = vi.hoisted(() => [] as string[][]);
const exits = vi.hoisted(() => [] as (() => void)[]);
const remembered = vi.hoisted(() => [] as unknown[][]);
const asked = vi.hoisted(() => [] as unknown[][]);

const scratch = takeScratchHome("mt-lost-muse-");
afterAll(() => scratch.release());

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: (_id: string, _file: string, args: string[]) => {
    argvs.push(args);
    const onExit = (heard: (exit: object) => void) => exits.push(() => heard({ exitCode: 0, signal: 9 }));
    return { term: { pid: 1, onData: () => ({ dispose: () => {} }), onExit, write: () => {} }, tmux: true, reattached: false };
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
  snapshotMuseSessions: async () => {
    await snapshot.answered;
    return new Set();
  },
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
  [looks, exits, remembered, asked].forEach((list) => (list.length = 0));
});

it("asks of its own terminal, and says that it is open", async () => {
  const id = randomUUID();
  const { entry, look } = await start(id);
  expect([look.watch.isCancelled(), look.watch.hasTerminal(), look.watch.canTellStarter]).toEqual([false, true, process.platform !== "win32"]);
  await look.watch.startedByOwn();
  expect(asked).toEqual([[id, entry]]);
});

it("looks for a session whose terminal was lost before the snapshot was there", async () => {
  let release: () => void = () => {};
  snapshot.answered = new Promise((resolve) => (release = resolve));
  const { exit } = await start(randomUUID());
  exit();
  expect(looks).toEqual([]);
  release();
  await settle();
  expect(looks.map(({ watch }) => [watch.isCancelled(), watch.hasTerminal()])).toEqual([[false, false]]);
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

it("knows a conversation as taken once any session is mapped to it, by a resume or by another server", async () => {
  const { look } = await start(randomUUID());
  const mapped = vi.spyOn(museConversations, "values");
  expect(look.watch.taken().has(FOUND)).toBe(false);
  mapped.mockImplementation(() => new Map([["other", { sessionId: "other", conversationId: FOUND, cwd: DIR, startedAt: 1 }]]).values());
  expect(look.watch.taken().has(FOUND)).toBe(true);
  mapped.mockRestore();
  look.watch.claim(FOUND);
  expect(look.watch.taken().has(FOUND)).toBe(true);
});
