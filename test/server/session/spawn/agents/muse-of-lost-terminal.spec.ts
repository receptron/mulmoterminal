// @vitest-environment node
// Until when a muse's conversation is looked for (#4329): past the loss of the terminal here, not past a close or a new one.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { MuseWatch } from "../../../../../server/agents/muse/muse-watch.js";
import { takeScratchHome } from "../../../../support/scratchHome.js";

interface Look {
  cwd: string;
  before: ReadonlySet<string>;
  watch: MuseWatch;
  answer: (id: string | null) => void;
}
const looks = vi.hoisted(() => [] as Look[]);
const snapshot = vi.hoisted(() => ({ answered: Promise.resolve(), ids: [] as string[] }));
/** What was done, in order: the snapshot of a directory, and the start. */
const done = vi.hoisted(() => [] as string[]);
/** Whether tmux still holds the session, as after a restart of the server. */
const pane = vi.hoisted(() => ({ isThere: false }));
const published = vi.hoisted(() => [] as string[]);
const argvs = vi.hoisted(() => [] as string[][]);
const exits = vi.hoisted(() => [] as (() => void)[]);
const remembered = vi.hoisted(() => [] as unknown[][]);
const asked = vi.hoisted(() => [] as unknown[][]);

const scratch = takeScratchHome("mt-lost-muse-");
afterAll(() => scratch.release());

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: (_id: string, _file: string, args: string[]) => {
    argvs.push(args);
    done.push("start");
    const onExit = (heard: (exit: object) => void) => exits.push(() => heard({ exitCode: 0, signal: 9 }));
    return { term: { pid: 1, onData: () => ({ dispose: () => {} }), onExit, write: () => {} }, tmux: true, reattached: pane.isThere };
  },
  ptyWouldReattach: () => pane.isThere,
}));
vi.mock("../../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHasSession: () => true,
  tmuxTakePaneExitRecord: () => null,
}));
vi.mock("../../../../../server/agents/muse/muse-mcp.js", () => ({ syncMuseMcpPlugin: () => {}, musePluginEnv: () => ({}) }));
vi.mock("../../../../../server/agents/muse/muse-session.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  snapshotMuseSessions: async (cwd: string) => {
    done.push(cwd);
    await snapshot.answered;
    return new Set(snapshot.ids);
  },
}));
vi.mock("../../../../../server/agents/muse/muse-watch.js", () => ({
  watchForMuseSession: (cwd: string, before: ReadonlySet<string>, watch: MuseWatch) => new Promise((answer) => looks.push({ cwd, before, watch, answer })),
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
const deps = {
  museBin: "muse",
  museModel: null,
  outputBufferLimit: 10,
  reap: (id: string) => ptys.delete(id),
  publishActivity: (id: string) => published.push(id),
} as never;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const start = async (id: string, resume: string | null = null) => {
  const entry = createMuseSpawner(deps).spawnMusePty(id, null, resume, DIR, { mcpGroups: [] });
  await settle();
  return { entry, look: looks.at(-1) as Look, exit: exits.at(-1) as () => void };
};

beforeEach(() => {
  vi.restoreAllMocks();
  ptys.clear();
  pane.isThere = false;
  snapshot.ids = [];
  [looks, exits, remembered, asked, done, published].forEach((list) => (list.length = 0));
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
  const found = { sessionId: id, conversationId: FOUND, cwd: DIR, startedAt: 1 };
  vi.spyOn(museConversations, "get").mockImplementation((key) => (key === id ? found : undefined));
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

it("resumes what the caller asked for, though no session is mapped to it, and does not look", async () => {
  const id = randomUUID();
  await start(id, FOUND);
  expect(argvs.at(-1)?.join(" ")).toContain(`--workspace ${DIR} resume ${FOUND}`);
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  expect(looks).toEqual([]);
});

it("looks in its own directory, with what was there before the start", async () => {
  snapshot.ids = ["old-1"];
  const { look } = await start(randomUUID());
  expect(done).toEqual([DIR, "start"]);
  expect([look.cwd, [...look.before]]).toEqual([DIR, ["old-1"]]);
});

it("looks for the conversation of a muse that ran on through a restart of the server, and records it", async () => {
  pane.isThere = true;
  snapshot.ids = [FOUND];
  const id = randomUUID();
  const { look } = await start(id);
  expect([look.watch.hasTerminal(), [...look.before]]).toEqual([true, [FOUND]]);
  look.answer(FOUND);
  await settle();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  expect(published).toEqual([id]);
});

it("records nothing when nothing was found", async () => {
  const { look } = await start(randomUUID());
  look.answer(null);
  await settle();
  expect([remembered, published]).toEqual([[], []]);
});

it("tells another session's look of a claim before it is recorded", async () => {
  const first = await start(randomUUID());
  const second = await start(randomUUID());
  const id = randomUUID();
  first.look.watch.claim(id);
  expect(remembered).toEqual([]);
  expect(second.look.watch.taken().has(id)).toBe(true);
});

it("does not ask who began one where the processes cannot be told", async () => {
  const real = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor;
  Object.defineProperty(process, "platform", { ...real, value: "win32" });
  try {
    expect((await start(randomUUID())).look.watch.canTellStarter).toBe(false);
  } finally {
    Object.defineProperty(process, "platform", real);
  }
});
