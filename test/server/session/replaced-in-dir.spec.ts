// @vitest-environment node
// An agent the server started alone in a worktree is not joined by the one that ended there before (#4308).
import { describe, it, expect, vi, beforeEach } from "vitest";
import path from "node:path";
import { takeScratchHome } from "../../support/scratchHome.js";

const known = vi.hoisted(() => ({ sessions: [] as string[], agents: [] as string[] | null }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAgentsHeld: async () => known.agents,
  tmuxHasSessionAsync: async (id: string) => known.sessions.includes(id),
}));

const scratch = takeScratchHome("mt-replaced-");
const { giveNoCellBeside, replacedReason } = await import("../../../server/session/replaced-in-dir.js");
const { noteLoneAgent } = await import("../../../server/session/lone-agents.js");
const { heldSessions } = await import("../../../server/session/agents-at-work.js");
const { markUnplacedSession, ptys, unplacedSessionRows } = await import("../../../server/session/registry.js");
scratch.release();

const idOf = (last: number): string => `99999999-2222-3333-4444-55555555555${last}`;
const [ENDED, OTHER] = [idOf(0), idOf(9)];
let DIR = "";
let nth = 0;
beforeEach(async () => {
  ptys.clear();
  Object.assign(known, { sessions: [], agents: [] });
  await heldSessions.look();
  nth += 1;
  DIR = `/wt/${nth}`;
});

describe("giveNoCellBeside", () => {
  it("drops the wait of agents that ended there, and of nobody else", async () => {
    const [ended, inside, beside, shell, unknown, started] = [1, 2, 3, 4, 5, 6].map(idOf);
    const dir = process.cwd();
    markUnplacedSession(ended, "codex", true, dir);
    markUnplacedSession(inside, "claude", true, path.join(dir, "server"));
    markUnplacedSession(beside, "codex", true, `${dir}-2`);
    markUnplacedSession(shell, "shell", true, dir);
    // The directory of this one is not known, which is not the one the server runs in.
    markUnplacedSession(unknown, "codex", true);
    markUnplacedSession(started, "codex", false, dir);
    await giveNoCellBeside(started, dir);
    expect(unplacedSessionRows().map(({ id }) => id)).toEqual([beside, shell, unknown, started]);
  });
});

describe("replacedReason", () => {
  const reason = () => replacedReason(ENDED, DIR);

  it("names the agent the server put there, with its terminal here or only in tmux, as after a restart", async () => {
    await noteLoneAgent(OTHER, DIR);
    ptys.set(OTHER, { cwd: DIR, agent: "codex" } as never);
    expect(await reason()).toContain(`${OTHER} already works in ${DIR}`);
    ptys.clear();
    known.agents = [OTHER];
    expect(await reason()).toContain(`${OTHER} already works in ${DIR}`);
    known.agents = [];
    expect(await reason()).toBeNull();
  });

  it("finds the one that works among several, by tmux alone", async () => {
    await noteLoneAgent(idOf(6), DIR);
    await noteLoneAgent(idOf(7), DIR);
    known.agents = [idOf(7)];
    expect(await reason()).toContain(`${idOf(7)} already works in ${DIR}`);
  });

  it("holds it while tmux does not say whether that one still works, and names it when it is known all the same", async () => {
    await noteLoneAgent(OTHER, DIR);
    known.agents = null;
    expect(await reason()).toContain(`did not say whether ${OTHER} still works`);
    ptys.set(OTHER, { cwd: DIR, agent: "codex" } as never);
    expect(await reason()).toContain("already works in");
  });

  it("holds nobody for an agent the user started, one elsewhere, or itself", async () => {
    ptys.set(OTHER, { cwd: DIR, agent: "codex" } as never);
    await noteLoneAgent(idOf(8), `${DIR}/server`);
    ptys.set(idOf(8), { cwd: `${DIR}/server`, agent: "codex" } as never);
    await noteLoneAgent(ENDED, DIR);
    known.agents = null;
    expect(await reason()).toBeNull();
  });

  it("does not hold one that is only connected to, though no more than a shell of it is left", async () => {
    await noteLoneAgent(OTHER, DIR);
    known.agents = [OTHER];
    known.sessions = [ENDED];
    expect(await reason()).toBeNull();
    known.sessions = [];
    ptys.set(ENDED, { cwd: DIR, agent: "claude" } as never);
    expect(await reason()).toBeNull();
  });
});
