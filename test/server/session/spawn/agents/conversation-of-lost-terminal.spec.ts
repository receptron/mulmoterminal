// @vitest-environment node
// The look for an agent's conversation outlives its terminal only when that was lost (#4329): the tmux client died and tmux
// holds the session. After a close, or in a terminal put in its place, what is found may be the next session's, for good.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../../support/scratchHome.js";

interface Look {
  isCancelled: () => boolean;
  claimed: Set<string>;
  answer: (found: unknown) => void;
}
const looks = vi.hoisted(() => [] as unknown[]);
const tmux = vi.hoisted(() => ({ hasSession: true, holdsAgent: true, held: [] as string[] }));
const exits = vi.hoisted(() => [] as (() => void)[]);
const remembered = vi.hoisted(() => [] as { session: string; conversation: string }[]);
const tracked = vi.hoisted(() => [] as string[]);

const scratch = takeScratchHome("mt-lost-terminal-");
afterAll(() => scratch.release());

const watch = vi.hoisted(() => (opts: { isCancelled: () => boolean; claimed: Set<string> }) => new Promise((answer) => looks.push({ ...opts, answer })));

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: () => {
    const onExit = (heard: (exit: object) => void) => exits.push(() => heard({ exitCode: 0, signal: 9 }));
    return { term: { pid: 1, onData: () => ({ dispose: () => {} }), onExit, write: () => {} }, tmux: true, reattached: false };
  },
  ptyWouldReattach: () => false,
}));
vi.mock("../../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxIsPsmux: () => false,
  tmuxHasSession: () => tmux.hasSession,
  tmuxAgentsHeld: async () => tmux.held,
  tmuxHeldSessionIdsAsync: async () => tmux.held,
  tmuxTakePaneExitRecord: () => null,
}));
vi.mock("../../../../../server/infra/process/tmux-agent-held.js", () => ({ tmuxHoldsAgentNow: () => tmux.holdsAgent }));
vi.mock("../../../../../server/agents/codex/codex-session.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  snapshotSessions: () => new Set(),
  watchForCodexSession: (_root: string, _before: unknown, opts: Parameters<typeof watch>[0]) => watch(opts),
}));
vi.mock("../../../../../server/agents/antigravity/antigravity-session.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  snapshotAntigravitySessions: () => new Set(),
  watchForAntigravitySession: (_root: string, _before: unknown, opts: Parameters<typeof watch>[0]) => watch(opts),
}));
// With no hooks of ours in the directory, only the look names an Antigravity conversation.
vi.mock("../../../../../server/agents/antigravity/antigravity-attribution.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  leavesAttributionToHooks: () => "watcher",
}));
vi.mock("../../../../../server/agents/antigravity/antigravity-hooks-file.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  syncAntigravityHooks: () => {},
}));
vi.mock("../../../../../server/agents/antigravity/antigravity-skills.js", () => ({ syncAntigravitySkillsConfig: () => {} }));
vi.mock("../../../../../server/session/spawn/setup/spawn-directory-mcp.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  syncDirectoryMcpForSpawn: () => {},
}));
vi.mock("../../../../../server/agents/muse/muse-session.js", () => ({
  snapshotMuseSessions: async () => new Set(),
  watchForMuseSession: (_cwd: string, _before: unknown, opts: Parameters<typeof watch>[0]) => watch(opts),
}));
vi.mock("../../../../../server/agents/muse/muse-mcp.js", () => ({ syncMuseMcpPlugin: () => {}, musePluginEnv: () => ({}) }));
vi.mock("../../../../../server/session/activity/codex-activity-track.js", () => ({ trackCodexActivity: (session: string) => tracked.push(session) }));
vi.mock("../../../../../server/session/registry.js", async (importOriginal) => {
  const remember = (session: string, conversation: string) => remembered.push({ session, conversation });
  return { ...(await importOriginal<object>()), rememberCodexRollout: remember, rememberAntigravityConversation: remember, rememberMuseSession: remember };
});

const { ptys } = await import("../../../../../server/session/registry.js");
const { heldSessions } = await import("../../../../../server/session/agents-at-work.js");
const { createCodexSpawner } = await import("../../../../../server/session/spawn/agents/spawn-codex.js");
const { createAntigravitySpawner } = await import("../../../../../server/session/spawn/agents/spawn-antigravity.js");
const { createMuseSpawner } = await import("../../../../../server/session/spawn/agents/spawn-muse.js");

const DIR = "/w";
const FOUND = "11723809-6245-4649-a089-d243228ab19b";
const FILE = `/codex/rollout-${FOUND}.jsonl`;
const reap = (id: string) => ptys.delete(id);
const deps = { codexBin: "codex", antigravityBin: "agy", museBin: "muse", outputBufferLimit: 10, reap, publishActivity: () => {} } as never;
const options = { mcpGroups: [] };

const agents = [
  { agent: "codex", start: (id: string) => createCodexSpawner(deps).spawnCodexPty(id, null, null, DIR, false), found: { id: FOUND, file: FILE }, claim: FILE },
  { agent: "antigravity", start: (id: string) => createAntigravitySpawner(deps).spawnAntigravityPty(id, null, null, DIR, options), found: FOUND, claim: FOUND },
  { agent: "muse", start: (id: string) => createMuseSpawner(deps).spawnMusePty(id, null, null, DIR, options), found: FOUND, claim: FOUND },
];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const newId = (): string => randomUUID();

beforeEach(() => {
  ptys.clear();
  [looks, exits, remembered, tracked].forEach((list) => (list.length = 0));
  Object.assign(tmux, { hasSession: true, holdsAgent: true, held: [] });
});

describe.each(agents)("the look for a $agent conversation", ({ agent, start, found, claim }) => {
  const started = async (id: string): Promise<{ look: Look; exit: () => void }> => {
    start(id);
    await settle();
    return { look: looks.at(-1) as Look, exit: exits.at(-1) as () => void };
  };
  // As the real look does: the claim is made with the choice, before anyone hears of it.
  const find = async (look: Look): Promise<void> => {
    look.claimed.add(claim);
    look.answer(found);
    await settle();
  };
  const closed = (id: string): void => void ptys.delete(id);

  beforeEach(() => tmux.held.push("unrelated"));

  it("goes on for a terminal that was lost, and ties what it finds to the session", async () => {
    const id = newId();
    const { look, exit } = await started(id);
    exit();
    expect(ptys.has(id)).toBe(false);
    expect(look.isCancelled()).toBe(false);
    await find(look);
    expect(remembered).toEqual([{ session: id, conversation: FOUND }]);
    expect(look.claimed.has(claim)).toBe(true);
    expect(tracked).toEqual([]);
  });

  it("records for a terminal that is still open, without asking tmux", async () => {
    const id = newId();
    tmux.holdsAgent = false;
    const { look } = await started(id);
    await find(look);
    expect(remembered).toEqual([{ session: id, conversation: FOUND }]);
    expect(tracked).toEqual(agent === "codex" ? [id] : []);
  });

  it("asks again before it writes, and gives back what it found once the lost agent has ended", async () => {
    const { look, exit } = await started(newId());
    exit();
    tmux.holdsAgent = false;
    expect(look.isCancelled()).toBe(false);
    await find(look);
    expect(remembered).toEqual([]);
    expect(look.claimed.has(claim)).toBe(false);
  });

  it("stops once a look at the sessions says that the lost agent has ended", async () => {
    const { look, exit } = await started(newId());
    exit();
    await heldSessions.look();
    expect(look.isCancelled()).toBe(true);
  });

  // tmux may still hold the session for a moment, which is what the first attempt went by.
  it("stops at an ordinary close, and leaves the conversation to the session started right after", async () => {
    const [first, next] = [newId(), newId()];
    const old = await started(first);
    closed(first);
    old.exit();
    heldSessions.note(first);
    const { look } = await started(next);
    expect(old.look.isCancelled()).toBe(true);
    await find(old.look);
    expect(remembered).toEqual([]);
    expect(look.claimed.has(claim)).toBe(false);
    await find(look);
    expect(remembered).toEqual([{ session: next, conversation: FOUND }]);
  });

  it("stops for a terminal that was replaced, also once the one in its place is lost or closed", async () => {
    const id = newId();
    const old = await started(id);
    old.exit();
    const { look, exit } = await started(id);
    expect(old.look.isCancelled()).toBe(true);
    exit();
    expect(old.look.isCancelled()).toBe(true);
    expect(look.isCancelled()).toBe(false);
    await find(old.look);
    expect(remembered).toEqual([]);
    await started(id);
    closed(id);
    expect(look.isCancelled()).toBe(true);
  });
});
