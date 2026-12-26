// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { TERMINAL_AGENTS } from "../../../common/sessionAgent.js";
import { takeScratchHome } from "../../support/scratchHome.js";

const tmuxHeld = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []));
vi.mock("../../../server/session/pty/pty-spawn.js", () => ({ ptyWouldReattach: () => false }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHeldIfInstalled: tmuxHeld,
  tmuxAgentsHeld: async () => [],
}));

const scratch = takeScratchHome("mt-alone-");
const { notBesideReason, requireStillAlone, startAlone, agentHereIn } = await import("../../../server/session/alone-in-dir.js");
const { createIssueSessionSpawner } = await import("../../../server/session/spawn/issue-session-spawn.js");
const { heldSessions, isAtWorkOnHost, isGoneOnHost, noteClientLost, runsUnopenedOnHost } = await import("../../../server/session/agents-at-work.js");
const { noteEnding } = await import("../../../server/session/pty/ending-ptys.js");
const { trackPtyExit } = await import("../../../server/session/pty/pty-kill.js");
const { ptys } = await import("../../../server/session/registry.js");
scratch.release();

let DIR = "/wt/0";
let nth = 0;
const enter = (session: string, cwd: string, agent = "claude"): void => void ptys.set(session, { cwd, agent } as never);
beforeEach(() => {
  ptys.clear();
  // One that has lost its terminal is known for good.
  nth += 1;
  DIR = `/wt/${nth}`;
});

it("sees an agent with a terminal in the directory or below it, but no shell, nor an agent that has ended", () => {
  enter("shell", DIR, "shell");
  enter("beside", `${DIR}-2`);
  expect(agentHereIn(DIR)).toBeUndefined();
  enter("below", `${DIR}/server`, "codex");
  expect(agentHereIn(DIR)).toBe("below");
  expect(agentHereIn(DIR, "below")).toBeUndefined();
  const over = vi.spyOn(heldSessions, "isAgentOver").mockImplementation((session) => session === "below");
  expect(agentHereIn(DIR)).toBeUndefined();
  over.mockRestore();
});

it("sees one that has lost its terminal here and runs on", () => {
  enter("lost", DIR);
  noteClientLost("lost");
  ptys.clear();
  expect(agentHereIn(DIR)).toBe("lost");
  const has = vi.spyOn(heldSessions, "has").mockReturnValue(false);
  expect(agentHereIn(DIR)).toBeUndefined();
  has.mockRestore();
});

it("sees one that was told to end until it has, and waits for that before it is taken for gone", async () => {
  let exit = (): void => {};
  const term = {
    onExit: (done: () => void) => {
      exit = done;
    },
  };
  trackPtyExit(term as never);
  noteEnding("slow", { agent: "codex", cwd: DIR, term } as never);
  expect(agentHereIn(DIR)).toBe("slow");
  // It works on, and there is no tmux to type into it by.
  expect([isAtWorkOnHost("slow"), runsUnopenedOnHost("slow")]).toEqual([true, false]);
  let isGone: boolean | undefined;
  const gone = isGoneOnHost("slow").then((is) => (isGone = is));
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(isGone).toBeUndefined();
  exit();
  expect(isAtWorkOnHost("slow")).toBe(false);
  expect(agentHereIn(DIR)).toBeUndefined();
  expect(await gone).toBe(true);
});

it("does not take for gone one that is told to end while tmux answers", async () => {
  enter("midway", DIR);
  tmuxHeld.mockImplementationOnce(async () => {
    ptys.delete("midway");
    noteEnding("midway", { agent: "codex", cwd: DIR, term: {} } as never);
    return [];
  });
  expect(await isGoneOnHost("midway")).toBe(false);
});

it("sees the first of two that were told to end under one session", () => {
  noteEnding("twice", { agent: "codex", cwd: DIR, term: {} } as never);
  noteEnding("twice", { agent: "codex", cwd: "/elsewhere", term: {} } as never);
  expect(agentHereIn(DIR)).toBe("twice");
});

it("does not wait for ever for one that does not end", async () => {
  vi.useFakeTimers();
  noteEnding("never", { agent: "codex", cwd: DIR, term: {} } as never);
  const gone = isGoneOnHost("never");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await gone).toBe(false);
  vi.useRealTimers();
});

it("holds only the one that is to start alone, and only while it starts", async () => {
  enter("first", DIR);
  expect(() => requireStillAlone("second")).not.toThrow();
  await expect(startAlone("second", DIR, async () => requireStillAlone("second"))).rejects.toThrow(`session first already works in ${DIR}`);
  await startAlone("second", DIR, async () => requireStillAlone("third"));
  expect(() => requireStillAlone("second")).not.toThrow();
  ptys.clear();
  await startAlone("second", DIR, async () => requireStillAlone("second"));
});

it("lets nobody start where one was started alone until tmux has said for the first time what runs", async () => {
  await startAlone("own", DIR, async () => undefined);
  expect(notBesideReason("old", DIR)).toContain("tmux did not say whether own still works");
  expect([notBesideReason("own", DIR), notBesideReason("old", `${DIR}/server`)]).toEqual([null, null]);
  await heldSessions.look();
  expect(notBesideReason("old", DIR)).toBeNull();
});

it("finds the one at work among those that were started alone there one after another", async () => {
  await heldSessions.look();
  // Known by no other case: a session keeps the place in the order that it was first noted at.
  for (const session of ["one", "two", "three"]) await startAlone(session, DIR, async () => undefined);
  enter("two", DIR);
  expect(notBesideReason("old", DIR)).toBe(`session two already works in ${DIR}`);
  ptys.clear();
  expect(notBesideReason("old", DIR)).toBeNull();
});

it("lets nobody start beside one that was started alone, from its start on and for as long as it works", async () => {
  await startAlone("own", DIR, async () => {
    expect(notBesideReason("old", DIR)).toBeNull();
    enter("own", DIR);
    // Its first prompt may take a while to be sent.
    expect(notBesideReason("old", DIR)).toBe(`session own already works in ${DIR}`);
  });
  expect([notBesideReason("own", DIR), notBesideReason("old", `${DIR}/server`)]).toEqual([null, null]);
  ptys.clear();
  expect(notBesideReason("old", DIR)).toBeNull();
  // Opened again, by a grid whose connection was cut or by the user.
  enter("own", DIR);
  expect(notBesideReason("old", DIR)).toContain("already works in");
});

/** Each spawner ends where the terminal is registered, which is where it is asked. */
const spawnerWhereAnotherCame = () => {
  const start = (session: string): never => {
    enter("first", DIR);
    requireStillAlone(session);
    return {} as never;
  };
  return createIssueSessionSpawner({
    ...{ spawnClaudePty: start, spawnCodexPty: start, spawnCopilotPty: start, spawnCursorPty: start },
    ...{ spawnAntigravityPty: start, spawnGrokPty: start, spawnMusePty: start },
    ...{
      groupsFor: async () => null,
      syncCursorMcp: async () => undefined,
      reserveWorktreeEnv: async () => undefined,
      bindAccount: async () => undefined,
      conversationOf: async () => null,
    },
  } as never);
};

it.each(TERMINAL_AGENTS)("asks for %s when it is told to, and otherwise starts it beside another as before", async (agent) => {
  await expect(spawnerWhereAnotherCame()(agent, DIR, "seed", true, null, { alone: true })).rejects.toThrow("session first already works in");
  await expect(spawnerWhereAnotherCame()(agent, DIR, "seed", true, null)).resolves.toMatchObject({ agent });
});
