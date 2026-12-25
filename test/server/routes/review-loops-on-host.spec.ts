// @vitest-environment node
// What a restarted server knows of the reviews of the one before (#4308), from its own files and from tmux.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { isAgentPaneAlone } from "../../../server/infra/process/tmux-key-route.js";
import { takeScratchHome } from "../../support/scratchHome.js";

const tmux = vi.hoisted(() => ({
  held: null as string[] | null,
  sessions: [] as string[],
  madeAt: new Map() as Map<string, number> | null,
  panes: "",
  asListed: () => {},
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAgentsHeld: async () => tmux.held,
  tmuxAgentPaneAlone: (_session: string, isRecorded: boolean) => isAgentPaneAlone(tmux.panes, isRecorded),
  tmuxHeldIfInstalled: async () => {
    tmux.asListed();
    return tmux.sessions;
  },
}));

vi.mock("../../../server/infra/process/tmux-sessions-made.js", () => ({ tmuxSessionsMadeAt: async () => tmux.madeAt }));

const scratch = takeScratchHome("mt-review-kept-");
const { reviewLoopsOnHost } = await import("../../../server/routes/review-loops-on-host.js");
const { agentAtWorkOnHost, dirOfUnopened, noteClientLost, runsUnopenedOnHost } = await import("../../../server/session/agents-at-work.js");
const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
const { isKeptForWork } = await import("../../../server/session/kept-for-work.js");
const { markUnplacedSession, ptys, unplacedSessionRows } = await import("../../../server/session/registry.js");
const { publishUnplacedOn } = await import("../../../server/session/unplaced-announce.js");
const { MULMOTERMINAL_HOME } = await import("../../../server/config/env.js");
scratch.release();

const loop: ReviewLoop = {
  repo: "owner/repo",
  pr: 7,
  author: "0b7d2c1e-1111-4222-8333-944455556666",
  reviewer: "1c8e3d2f-2222-4333-8444-a55566667777",
  workspace: "/review/7",
  clone: "/src/repo",
  agent: "codex",
  rounds: [],
  running: false,
  launches: 1,
};

const NOWHERE = "2d9f4e30-3333-4444-8555-b66677778888";
beforeEach(() => ptys.clear());

it("is not settled before tmux has answered", async () => {
  const { isSettled } = reviewLoopsOnHost();
  expect(await isSettled()).toBe(false);
  tmux.held = [loop.reviewer, NOWHERE];
  expect(await isSettled()).toBe(true);
  // What it said once says nothing of now.
  tmux.held = null;
  expect(await isSettled()).toBe(false);
});

it("takes none for running on that was made after what is known of it was saved", async () => {
  const { isSettled, runsOn } = reviewLoopsOnHost();
  tmux.held = [loop.reviewer, NOWHERE];
  tmux.madeAt = null;
  expect(await isSettled()).toBe(false);
  tmux.madeAt = new Map([[loop.reviewer, 5000]]);
  expect(await isSettled()).toBe(true);
  expect([runsOn(loop.reviewer), runsOn(loop.reviewer, 5000), runsOn(loop.reviewer, 4999), runsOn(NOWHERE, 1)]).toEqual([true, true, false, true]);
  tmux.madeAt = new Map();
});

it("takes no shell that is left of an agent for that agent", async () => {
  const { isSettled, runsOn } = reviewLoopsOnHost();
  tmux.held = [NOWHERE];
  await isSettled();
  // A page has connected to what is left of it.
  ptys.set(loop.reviewer, { agent: "codex", cwd: "/review/7", reattached: true, recordsExit: true } as never);
  expect(runsOn(loop.reviewer)).toBe(false);
  ptys.delete(loop.reviewer);
  tmux.held = [loop.reviewer, NOWHERE];
  await isSettled();
});

it("takes one for running on only by its own pane, not by a terminal that was lost while tmux was asked", async () => {
  const { isSettled, runsOn } = reviewLoopsOnHost();
  tmux.held = [NOWHERE];
  const settled = isSettled();
  noteClientLost(loop.author, { agent: "claude", cwd: "/a", reattached: true });
  await settled;
  // Lost after tmux had answered, or before it was asked: neither says that the agent is there.
  noteClientLost(loop.author, { agent: "claude", cwd: "/a", reattached: true });
  expect(runsUnopenedOnHost(loop.author)).toBe(true);
  expect(runsOn(loop.author)).toBe(false);
  tmux.held = [loop.reviewer, NOWHERE];
  await isSettled();
});

it("names a reviewer that has ended for as long as it is not on disk that no page is to open it", async () => {
  let written = (): void => undefined;
  const append = vi.spyOn(fs, "appendFile").mockImplementationOnce(() => new Promise<void>((resolve) => (written = resolve)));
  const { loops, saveLoops, retireReviewer } = reviewLoopsOnHost();
  const savedReviews = (): string[] =>
    (existsSync(MULMOTERMINAL_HOME) ? readdirSync(MULMOTERMINAL_HOME) : []).filter((name) => name.startsWith("review-loops"));
  const before = savedReviews();
  retireReviewer("3e0a5f41-4444-4555-8666-c77788889999");
  loops.set("owner/repo#9", { ...loop, pr: 9, reviewer: "", workspace: null });
  saveLoops();
  await vi.waitFor(() => expect(append).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(savedReviews()).toEqual(before);
  written();
  await vi.waitFor(() => expect(savedReviews()).not.toEqual(before));
  loops.clear();
  append.mockRestore();
  await whenSessionStatePersisted();
});

it("has no page open a reviewer that ended with no terminal here once its review went on", async () => {
  const reviewer = "4f1b6052-5555-4666-8777-d8889999aaaa";
  markUnplacedSession(reviewer, "codex");
  const { adoptReviewer, isSettled, offerReviewers, retireReviewer } = reviewLoopsOnHost();
  const isOffered = (): boolean => unplacedSessionRows().some(({ id }) => id === reviewer);
  tmux.held = [reviewer, NOWHERE];
  await isSettled();
  adoptReviewer({ ...loop, reviewer });
  offerReviewers();
  expect(isOffered()).toBe(true);
  tmux.held = [NOWHERE];
  await isSettled();
  expect(isOffered()).toBe(false);
  retireReviewer(reviewer);
  tmux.held = [loop.reviewer, NOWHERE];
  await isSettled();
});

const HERE = { agent: "codex", cwd: "/review/7", recordsExit: true, reattached: true };
const OPENED_SINCE = { agent: "codex", cwd: "/review/7", recordsExit: true };

/** What tmux says of the pane in use: the panes beside it, the windows, and whether the agent was started in it. */
const ALONE = "1|1|1";

it.each<[string, { panes: string; left: boolean; terminal?: object; opened?: object }, boolean]>([
  ["the reviewer alone, with no terminal here", { panes: ALONE, left: true }, true],
  ["the reviewer alone, in its terminal", { panes: ALONE, left: true, terminal: HERE }, true],
  ["nothing", { panes: "", left: false }, true],
  ["the reviewer, and another pane beside it", { panes: "2|1|1", left: true }, false],
  ["the reviewer, and another window", { panes: "1|2|1", left: true }, false],
  ["a shell that was beside it", { panes: "1|1|0", left: true }, false],
  ["a shell that was beside it, in the terminal it was in until just now", { panes: "1|1|0", left: true, terminal: HERE }, false],
  ["what tmux, or psmux, does not tell", { panes: "", left: true, terminal: HERE }, false],
  ["an agent opened there since, alone", { panes: ALONE, left: true, opened: OPENED_SINCE }, false],
  ["an agent opened there once nothing was left", { panes: "", left: false, opened: OPENED_SINCE }, false],
])("closes the session of a reviewer of before when in it is %s: %#", async (_what, { panes, left, terminal, opened }, isClosed) => {
  const reviewer = "5a2c7163-6666-4777-8888-e999aaaabbbb";
  const { adoptReviewer, closeIfOurs, isSettled } = reviewLoopsOnHost();
  const close = vi.fn(() => "closed");
  adoptReviewer({ ...loop, reviewer, workspace: null });
  if (terminal !== undefined) ptys.set(reviewer, terminal as never);
  tmux.held = [reviewer, NOWHERE];
  await isSettled();
  [tmux.panes, tmux.sessions] = [panes, left ? [reviewer] : []];
  if (opened !== undefined) ptys.set(reviewer, opened as never);
  expect([await closeIfOurs(reviewer, close), close.mock.calls.length]).toEqual(isClosed ? ["closed", 1] : [null, 0]);
  ptys.clear();
  [tmux.held, tmux.panes, tmux.sessions] = [[loop.reviewer, NOWHERE], "", []];
  await isSettled();
});

it("closes the reviewer in the same step that finds it alone, for that can change at any moment", async () => {
  const reviewer = "ad71c6b8-bbbb-4ccc-8ddd-deeeffff0000";
  const { adoptReviewer, closeIfOurs } = reviewLoopsOnHost();
  adoptReviewer({ ...loop, reviewer, workspace: null });
  [tmux.panes, tmux.sessions] = [ALONE, [reviewer]];
  const close = vi.fn();
  const closing = closeIfOurs(reviewer, close);
  tmux.panes = "2|1|1";
  expect(close).toHaveBeenCalledOnce();
  await closing;
  [tmux.panes, tmux.sessions] = ["", []];
});

it.each<[string, { panes: string; left?: boolean; terminal?: object }, boolean]>([
  ["it is alone", { panes: ALONE, terminal: { ...OPENED_SINCE, tmux: true } }, true],
  ["there is no tmux that could hold more than it", { panes: "", terminal: { ...OPENED_SINCE, tmux: false } }, true],
  ["another pane is beside it", { panes: "2|1|1", terminal: { ...OPENED_SINCE, tmux: true } }, false],
  ["only a shell is left of it", { panes: "1|1|0" }, false],
  ["nothing is left of it", { panes: "", left: false }, true],
])("closes one that was started here, where nobody asked for it, by whether %s", async (_what, { panes, left = true, terminal }, isClosed) => {
  const reviewer = "bf71d7c9-cccc-4ddd-8eee-ef0011112222";
  if (terminal !== undefined) ptys.set(reviewer, terminal as never);
  [tmux.panes, tmux.sessions] = [panes, left ? [reviewer] : []];
  expect(await reviewLoopsOnHost().closeIfAlone(reviewer, () => "closed")).toBe(isClosed ? "closed" : null);
  [tmux.panes, tmux.sessions] = ["", []];
});

it("closes one that was started here as it is told", async () => {
  const reviewer = "7c4e9385-8888-4999-8aaa-abbbccccdddd";
  [tmux.held, tmux.sessions] = [null, [reviewer]];
  expect(await reviewLoopsOnHost().closeIfOurs(reviewer, () => "closed")).toBe("closed");
  [tmux.held, tmux.sessions] = [[loop.reviewer, NOWHERE], []];
});

it("does not take a terminal of a reviewer of before that was lost meanwhile for the reviewer", async () => {
  const reviewer = "8d5fa496-9999-4aaa-8bbb-bcccddddeeee";
  const { adoptReviewer, closeIfOurs, isSettled } = reviewLoopsOnHost();
  adoptReviewer({ ...loop, reviewer, workspace: null });
  [tmux.held, tmux.sessions] = [[NOWHERE], [reviewer]];
  const closing = closeIfOurs(reviewer, () => "closed");
  noteClientLost(reviewer, { agent: "codex", cwd: "/review/7", reattached: true });
  expect(await closing).toBeNull();
  [tmux.held, tmux.sessions] = [[loop.reviewer, NOWHERE], []];
  await isSettled();
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])("closes no agent that is opened where nothing was left, however late: %i steps after tmux was asked", async (steps) => {
  const reviewer = "9e60b5a7-aaaa-4bbb-8ccc-cdddeeeeffff";
  const { adoptReviewer, closeIfOurs, isSettled } = reviewLoopsOnHost();
  adoptReviewer({ ...loop, reviewer, workspace: null });
  [tmux.held, tmux.sessions] = [[NOWHERE], []];
  const openAfter = async (): Promise<void> => {
    for (let step = 0; step < steps; step += 1) await null;
    ptys.set(reviewer, OPENED_SINCE as never);
  };
  tmux.asListed = () => {
    openAfter().catch(() => undefined);
  };
  const wasOpen = vi.fn(() => ptys.has(reviewer));
  await closeIfOurs(reviewer, wasOpen);
  expect(wasOpen).not.toHaveReturnedWith(true);
  tmux.asListed = () => {};
  ptys.clear();
  tmux.held = [loop.reviewer, NOWHERE];
  await isSettled();
});

it("gives a page no reviewer of which it cannot be told whether it runs, and tells the page once it can", async () => {
  const reviewer = "6b3d8274-7777-4888-8999-faaabbbbcccc";
  markUnplacedSession(reviewer, "codex");
  const { adoptReviewer, isSettled, lookAgain, offerReviewers, retireReviewer } = reviewLoopsOnHost();
  const isOffered = (): boolean => unplacedSessionRows().some(({ id }) => id === reviewer);
  tmux.held = [reviewer, NOWHERE];
  await isSettled();
  adoptReviewer({ ...loop, reviewer });
  offerReviewers();
  const announced = vi.fn();
  publishUnplacedOn((_channel, { sessionId }) => announced(sessionId));
  vi.useFakeTimers();
  tmux.held = null;
  expect(await lookAgain()).toBe(false);
  expect(isOffered()).toBe(false);
  await vi.advanceTimersByTimeAsync(6000);
  expect(announced).not.toHaveBeenCalled();
  tmux.held = [reviewer, NOWHERE];
  await vi.advanceTimersByTimeAsync(6000);
  expect([isOffered(), announced.mock.calls]).toEqual([true, [[reviewer]]]);
  vi.useRealTimers();
  publishUnplacedOn(null);
  retireReviewer(reviewer);
  tmux.held = [loop.reviewer, NOWHERE];
  await isSettled();
});

it("has no page open an ended reviewer by itself", () => {
  markUnplacedSession(NOWHERE, "codex");
  expect(unplacedSessionRows().map(({ id }) => id)).toEqual([NOWHERE]);
  reviewLoopsOnHost().retireReviewer(NOWHERE);
  expect(unplacedSessionRows()).toEqual([]);
});

it("knows the agent of a reviewer that runs on with no terminal here, and of none that ended", () => {
  const { adoptReviewer } = reviewLoopsOnHost();
  expect(runsUnopenedOnHost(loop.reviewer)).toBe(true);
  expect(agentAtWorkOnHost(loop.reviewer)).toBeUndefined();
  adoptReviewer(loop);
  expect(agentAtWorkOnHost(loop.reviewer)).toBe("codex");
  // Also one of which it is not known where it works.
  adoptReviewer({ ...loop, reviewer: NOWHERE });
  expect(agentAtWorkOnHost(NOWHERE)).toBe("codex");
  // Where it works is known to whoever reads its replies.
  adoptReviewer({ ...loop, dir: "/named/dir" });
  expect(dirOfUnopened(loop.reviewer)).toBe("/named/dir");
  expect(dirOfUnopened(loop.author)).toBeUndefined();
  adoptReviewer({ ...loop, reviewer: loop.author });
  expect(agentAtWorkOnHost(loop.author)).toBeUndefined();
});

it("takes one for running on only when no page has opened its session anew", () => {
  const { runsOn, dirOf } = reviewLoopsOnHost();
  expect(runsOn(loop.reviewer)).toBe(true);
  expect(runsOn(loop.author)).toBe(false);
  ptys.set(loop.reviewer, { agent: "codex", cwd: "/review/7", reattached: true } as never);
  expect(runsOn(loop.reviewer)).toBe(true);
  expect(dirOf(loop.reviewer)).toBe("/review/7");
  ptys.set(loop.reviewer, { agent: "codex", cwd: "/review/7" } as never);
  expect(runsOn(loop.reviewer)).toBe(false);
  // Its terminal here is lost since: it is still the one that was opened anew.
  noteClientLost(loop.reviewer);
  ptys.delete(loop.reviewer);
  expect([runsUnopenedOnHost(loop.reviewer), runsOn(loop.reviewer)]).toEqual([true, false]);
  // And also with the next one, which only reattaches to it, and once that is lost too.
  ptys.set(loop.reviewer, { agent: "codex", cwd: "/review/7", reattached: true } as never);
  expect(runsOn(loop.reviewer)).toBe(false);
  noteClientLost(loop.reviewer);
  ptys.delete(loop.reviewer);
  expect(runsOn(loop.reviewer)).toBe(false);
  // The terminal of one that runs on may be lost as well.
  ptys.set(NOWHERE, { agent: "codex", cwd: "/n", reattached: true } as never);
  noteClientLost(NOWHERE);
  ptys.delete(NOWHERE);
  expect(runsOn(NOWHERE)).toBe(true);
});

it("writes what is under way to a file of this server's own by the time it exits, and finds it there again", async () => {
  const before = reviewLoopsOnHost();
  before.loops.set("owner/repo#7", loop);
  before.saveLoops();
  await whenSessionStatePersisted();
  const [name = ""] = readdirSync(MULMOTERMINAL_HOME).filter((file) => file.startsWith("review-loops-"));
  expect(JSON.parse(readFileSync(path.join(MULMOTERMINAL_HOME, name), "utf8"))).toEqual([{ ...loop, savedAt: expect.any(Number) }]);
  const next = reviewLoopsOnHost();
  // Asked by the sweep of idle sessions, which comes before anything is taken up.
  expect([loop.reviewer, loop.author].map(isKeptForWork)).toEqual([true, false]);
  expect(await next.restoreLoops()).toEqual([{ ...loop, savedAt: expect.any(Number) }]);
  expect(isKeptForWork(loop.reviewer)).toBe(true);
  tmux.held = [];
  expect(await next.isSettled()).toBe(true);
  expect(isKeptForWork(loop.reviewer)).toBe(false);
});
