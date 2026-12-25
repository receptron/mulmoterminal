// @vitest-environment node
// A codex whose terminal here is lost before its conversation is known (#4329): from then on only the rollout that it holds
// open itself says which one it is. One that merely appears may be the next session's, and what is recorded stays.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../../support/scratchHome.js";

interface Look {
  isCancelled: () => boolean;
  answer: (found: unknown) => void;
}
const looks = vi.hoisted(() => [] as Look[]);
const tmux = vi.hoisted(() => ({ reattached: false }));
const exits = vi.hoisted(() => [] as (() => void)[]);
const remembered = vi.hoisted(() => [] as unknown[][]);
const tracked = vi.hoisted(() => [] as string[]);
const rollouts = vi.hoisted(() => ({
  known: new Map<string, { sessionId: string; conversationId: string }>(),
  // Of the agent's own pane; undefined when it is gone.
  open: vi.fn<(id: string) => Promise<string | null | undefined>>(),
  scheduledRead: Promise.resolve(true),
  meta: vi.fn<() => Promise<{ id: string }>>(),
  firstPrompt: null as string | null,
}));

const scratch = takeScratchHome("mt-lost-terminal-");
afterAll(() => scratch.release());

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: () => {
    const onExit = (heard: (exit: object) => void) => exits.push(() => heard({ exitCode: 0, signal: 9 }));
    return { term: { pid: 1, onData: () => ({ dispose: () => {} }), onExit, write: () => {} }, tmux: true, reattached: tmux.reattached };
  },
  ptyWouldReattach: () => false,
}));
vi.mock("../../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHasSession: () => true,
  tmuxTakePaneExitRecord: () => null,
}));
vi.mock("../../../../../server/agents/codex/codex-session.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  snapshotSessions: () => new Set(),
  readSessionMeta: rollouts.meta,
  watchForCodexSession: (_root: string, _before: unknown, opts: Pick<Look, "isCancelled">) => new Promise((answer) => looks.push({ ...opts, answer })),
}));
vi.mock("../../../../../server/agents/codex/codex-run-seed.js", () => ({ readFirstCodexPrompt: async () => rollouts.firstPrompt }));
vi.mock("../../../../../server/session/spawn/agents/codex-open-rollout-recovery.js", () => ({
  findOpenCodexRollout: async () => null,
  findRolloutOfAgentPane: rollouts.open,
}));
vi.mock("../../../../../server/session/activity/codex-activity-track.js", () => ({ trackCodexActivity: (session: string) => tracked.push(session) }));
vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rememberCodexRollout: (...record: unknown[]) => remembered.push(record),
  codexRollouts: rollouts.known,
  refreshUserScheduledSessions: () => rollouts.scheduledRead,
  isUserScheduledSession: () => false,
}));

const { noteOwnCodexRollout } = await import("../../../../../server/session/codex-rollout-claims.js");
const { claimedCodexRollouts, ptys } = await import("../../../../../server/session/registry.js");
const { createCodexSpawner } = await import("../../../../../server/session/spawn/agents/spawn-codex.js");

const DIR = "/w";
const FOUND = "11723809-6245-4649-a089-d243228ab19b";
const FILE = `/codex/rollout-${FOUND}.jsonl`;
const deps = { codexBin: "codex", outputBufferLimit: 10, reap: (id: string) => ptys.delete(id), publishActivity: () => {} } as never;
const start = (id: string) => createCodexSpawner(deps).spawnCodexPty(id, null, null, DIR, false);
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const started = async (): Promise<{ id: string; look: Look; exit: () => void }> => {
  const id = randomUUID();
  start(id);
  await settle();
  return { id, look: looks.at(-1) as Look, exit: exits.at(-1) as () => void };
};
/** As the real look does once it is cancelled: it gives back what it found, and names nothing. */
const giveUp = async (look: Look): Promise<void> => {
  expect(look.isCancelled()).toBe(true);
  look.answer(null);
  await settle();
};
const lost = async (): Promise<string> => {
  const { id, look, exit } = await started();
  exit();
  expect(ptys.has(id)).toBe(false);
  await giveUp(look);
  return id;
};
// Each look starts PowerShell on Windows, so they are further apart there.
const UNTIL_NEXT_LOOK_MS = process.platform === "win32" ? 60_000 : 10_000;
const later = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(UNTIL_NEXT_LOOK_MS);
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  ptys.clear();
  claimedCodexRollouts.clear();
  rollouts.known.clear();
  [looks, exits, remembered, tracked].forEach((list) => (list.length = 0));
  tmux.reattached = false;
  rollouts.scheduledRead = Promise.resolve(true);
  rollouts.open.mockReset().mockResolvedValue(FILE);
  rollouts.meta.mockReset().mockResolvedValue({ id: FOUND });
});
afterEach(() => vi.useRealTimers());

it("records the rollout that the agent holds open, and does not follow its turns", async () => {
  const id = await lost();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  expect(claimedCodexRollouts.has(FILE)).toBe(true);
  expect(tracked).toEqual([]);
  await later();
  expect(rollouts.open).toHaveBeenCalledTimes(1);
});

it("asks again while the agent has none open yet, or nobody can say", async () => {
  rollouts.open.mockResolvedValue(null);
  const id = await lost();
  await later();
  expect(remembered).toEqual([]);
  rollouts.open.mockResolvedValue(FILE);
  await later();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
});

it("stops asking once the agent has ended", async () => {
  rollouts.open.mockResolvedValue(undefined);
  await lost();
  await later();
  expect(rollouts.open).toHaveBeenCalledTimes(1);
  expect(remembered).toEqual([]);
});

it("stops asking once the session has a terminal again, also when that comes while it asks", async () => {
  rollouts.open.mockResolvedValue(null);
  const waiting = await lost();
  start(waiting);
  await later();
  expect(rollouts.open).toHaveBeenCalledTimes(1);

  let answer: (file: string) => void = () => {};
  rollouts.open.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const asking = await lost();
  start(asking);
  answer(FILE);
  await settle();
  expect(remembered).toEqual([]);
});

it.each([
  { what: "claimed by another session here", take: () => claimedCodexRollouts.add(FILE) },
  { what: "recorded for another session", take: () => rollouts.known.set("other", { sessionId: "other", conversationId: FOUND }) },
])("does not take one that is $what", async ({ take }) => {
  take();
  await lost();
  expect(remembered).toEqual([]);
});

it("takes the one that the look had already known for its own, which no other session may", async () => {
  const { id, look, exit } = await started();
  claimedCodexRollouts.add(FILE);
  noteOwnCodexRollout(id, FILE);
  exit();
  await giveUp(look);
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  await lost();
  expect(remembered).toHaveLength(1);
});

it("asks once more who has it after it has read whose it is", async () => {
  let answer: (meta: { id: string }) => void = () => {};
  const reading = async (): Promise<string> => {
    rollouts.meta.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    return await lost();
  };
  start(await reading());
  answer({ id: FOUND });
  await settle();
  expect(remembered).toEqual([]);
  expect(claimedCodexRollouts.has(FILE)).toBe(false);

  await reading();
  claimedCodexRollouts.add(FILE);
  answer({ id: FOUND });
  await settle();
  expect(remembered).toEqual([]);
});

it("ties a scheduled run only to a conversation that began with its own prompt", async () => {
  const id = randomUUID();
  createCodexSpawner(deps).spawnCodexPty(id, null, null, DIR, false, { initialPrompt: "do it", attributeBySeed: true });
  await settle();
  rollouts.firstPrompt = "something the user typed first";
  (exits.at(-1) as () => void)();
  await giveUp(looks.at(-1) as Look);
  expect(remembered).toEqual([]);
  rollouts.firstPrompt = "do it";
  await later();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
});

it("does not ask for a terminal that was closed", async () => {
  const { id, look, exit } = await started();
  ptys.delete(id);
  exit();
  await giveUp(look);
  expect(rollouts.open).not.toHaveBeenCalled();
});

it("finds it too for a survivor that is lost while its start still reads the scheduled runs", async () => {
  tmux.reattached = true;
  let answer: (readable: boolean) => void = () => {};
  rollouts.scheduledRead = new Promise((resolve) => (answer = resolve));
  const id = randomUUID();
  start(id);
  (exits.at(-1) as () => void)();
  answer(true);
  await settle();
  await giveUp(looks.at(-1) as Look);
  expect(remembered).toEqual([[id, FOUND, DIR]]);
});

it("goes by the look, as before, for a terminal that is open", async () => {
  const { id, look } = await started();
  look.answer({ id: FOUND, file: FILE });
  await settle();
  expect(remembered).toEqual([[id, FOUND, DIR]]);
  expect(tracked).toEqual([id]);
  expect(rollouts.open).not.toHaveBeenCalled();
});
