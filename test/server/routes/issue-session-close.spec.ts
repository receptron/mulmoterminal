// @vitest-environment node
// closeIssueSession (#3428): what must not happen is a session closing an implementer it did not start,
// a still-working one closed without force, another implementer's reviewer closed, or a worktree
// removed while its cell is still open.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Express } from "express";
import { isEndedUnasked } from "../../../server/routes/reviewEnds.js";
import { endReviewsOf, closeImplementer, mountIssueSessionCloseRoute, type IssueSessionCloseDeps } from "../../../server/routes/issue-session-close.js";
import type { IssueSession } from "../../../server/routes/issueSessions.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";

const PARENT = "0b7d2c1e-1111-4222-8333-944455556666";
const IMPLEMENTER = "1c8e3d2f-2222-4333-8444-a55566667777";
const OTHER = "2d9f4e3a-3333-4444-8555-b66677778888";

const entry = (over: Partial<IssueSession> = {}): IssueSession => ({
  session: IMPLEMENTER,
  parent: PARENT,
  repo: "owner/repo",
  issue: 7,
  agent: "claude",
  worktree: "/wt/7",
  branch: "issue/7-thing",
  startedAtMs: 0,
  finished: "merged",
  blockedTold: false,
  prUnreadable: 0,
  ...over,
});

const loop = (pr: number, author: string, reviewer: string): ReviewLoop => ({
  repo: "owner/repo",
  pr,
  author,
  reviewer,
  workspace: null,
  rounds: [],
  running: false,
  launches: 0,
});

let sessions: Map<string, IssueSession>;
let loops: Map<string, ReviewLoop>;
let calls: string[];
let stillOpen: Set<string>;
let leftOver: Set<string>;
let shells: Set<string>;
/** Those that tmux says nothing of: they seem ended, and nothing ended them. */
let unanswered: Set<string>;
/** Those that were told to end and run on. */
let slow: Set<string>;
let closing: Map<string, Promise<void>>;
let leaving: Map<symbol, string>;
let isTakenOver: boolean;
let isNeeded: boolean;
let canLook: boolean;
/** The queue is about to go on in it. */
let goesOnIn: string | null;
/** Something runs in its terminal, be it a shell beside the agent. */
let running: Set<string>;
/** The user has something open beside the reviewer, which was started here. */
let beside: Set<string>;
const noteClosed = vi.fn<IssueSessionCloseDeps["noteClosed"]>();
const takeStock = vi.fn<IssueSessionCloseDeps["takeStock"]>();
const removeWorktree = vi.fn<IssueSessionCloseDeps["removeWorktree"]>();
const dropWorkspace = vi.fn<IssueSessionCloseDeps["dropWorkspace"]>();

function deps(): IssueSessionCloseDeps {
  return {
    sessions,
    loops,
    close: (session) => {
      calls.push(`close ${session}`);
      if (session === "throws") throw new Error("tmux gone");
      const ended = !stillOpen.has(session);
      const wasKilled = ended && !unanswered.has(session);
      if (wasKilled && !slow.has(session)) running.delete(session);
      return { ended, wasKilled };
    },
    isGone: async (session) => !running.has(session) && !leftOver.has(session) && !unanswered.has(session) && !slow.has(session),
    isEnding: (session) => slow.has(session),
    closeIfOurs: async (session, close) => (shells.has(session) ? null : close()),
    closeIfAlone: async (session, close) => (shells.has(session) || beside.has(session) ? null : close()),
    takeStock,
    closing,
    leaving,
    isTakenOver: () => isTakenOver,
    isWorktreeNeeded: async () => isNeeded,
    lookAtSessions: async () => canLook,
    noteClosed,
    goesOnIn: async (session) => session === goesOnIn,
    dropWorkspace,
    removeWorktree,
  };
}

beforeEach(() => {
  sessions = new Map([[IMPLEMENTER, entry()]]);
  loops = new Map([
    ["owner/repo#9", loop(9, IMPLEMENTER, "r-mine")],
    ["owner/repo#10", loop(10, OTHER, "r-other")],
  ]);
  calls = [];
  [stillOpen, leftOver, closing, leaving, isTakenOver] = [new Set(), new Set(), new Map(), new Map(), false];
  [canLook, running, unanswered, slow] = [true, new Set(), new Set(), new Set()];
  [goesOnIn, isNeeded] = [null, false];
  [shells, beside] = [new Set(), new Set()];
  noteClosed.mockReset();
  takeStock.mockReset().mockResolvedValue(null);
  dropWorkspace.mockReset();
  dropWorkspace.mockImplementation(async (dropped) => void calls.push(`drop ${dropped.reviewer}`));
  removeWorktree.mockReset();
  removeWorktree.mockImplementation(async ({ worktree }) => {
    calls.push(`remove ${worktree}`);
    return { removed: true };
  });
});

it("ends the reviews of a session that is gone on with, but no reviewer somebody has opened again since", async () => {
  loops.set("owner/repo#11", { ...loop(11, IMPLEMENTER, "r-theirs"), openedAnew: ["r-theirs"] });
  const before = [...loops.values()];
  await endReviewsOf(deps(), IMPLEMENTER);
  expect(before.filter(isEndedUnasked).map(({ reviewer }) => reviewer)).toEqual(["r-mine", "r-theirs"]);
  expect(calls).toEqual(["close r-mine", "drop r-mine"]);
  expect([...loops.keys()]).toEqual(["owner/repo#10"]);
});

it("ends no reviewer the user works beside when its implementer is gone on with, as it does once the work is over", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  beside.add("r-mine");
  await endReviewsOf(deps(), IMPLEMENTER);
  expect([calls, [...loops.keys()]]).toEqual([[], ["owner/repo#10"]]);
  loops.set("owner/repo#9", loop(9, IMPLEMENTER, "r-mine"));
  await closeImplementer(deps(), entry());
  expect(calls).toContain("close r-mine");
  logged.mockRestore();
});

it("leaves a shell that is left of a reviewer alone, and its worktree, unless it is told to close all", async () => {
  shells.add("r-mine");
  await closeImplementer(deps(), entry());
  expect(calls).not.toContain("close r-mine");
  expect(calls).not.toContain("drop r-mine");
  loops.set("owner/repo#9", loop(9, IMPLEMENTER, "r-mine"));
  await closeImplementer(deps(), entry(), { isForced: true });
  expect(calls).toContain("close r-mine");
});

describe("closeImplementer", () => {
  it("closes its reviewers, then its cell, then its worktree, and forgets it", async () => {
    const result = await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(calls).toEqual(["close r-mine", "drop r-mine", `close ${IMPLEMENTER}`, "remove /wt/7"]);
    expect(result).toEqual({ reviewersClosed: ["r-mine"], reviewersLeft: [], implementerClosed: true, kept: null, worktree: { removed: true } });
    expect(noteClosed.mock.calls).toEqual([[entry(), null]]);
    expect(sessions.has(IMPLEMENTER)).toBe(false);
    expect([...loops.keys()]).toEqual(["owner/repo#10"]);
  });

  it("leaves the worktree, and keeps the implementer to close again, when the cell would not close", async () => {
    stillOpen.add(IMPLEMENTER);
    const result = await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(removeWorktree).not.toHaveBeenCalled();
    expect(result.worktree).toBeNull();
    expect(result.implementerClosed).toBe(false);
    expect(noteClosed).toHaveBeenCalledWith(entry(), expect.stringContaining("Could not close implementer session"));
    expect(sessions.has(IMPLEMENTER)).toBe(true);
    stillOpen.delete(IMPLEMENTER);
    const again = sessions.get(IMPLEMENTER);
    if (again === undefined) throw new Error("expected it kept");
    expect((await closeImplementer(deps(), again, { holdsPlace: true })).worktree).toEqual({ removed: true });
  });

  it("reports a reviewer that would not close, or threw, keeps its worktree, and still closes the implementer", async () => {
    loops.set("owner/repo#11", loop(11, IMPLEMENTER, "throws"));
    stillOpen.add("r-mine");
    const result = await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(result.reviewersLeft).toEqual(["r-mine", "throws"]);
    expect(dropWorkspace).not.toHaveBeenCalled();
    expect(result.implementerClosed).toBe(true);
  });

  it("ends a loop whose reviewer is still starting without closing anything for it", async () => {
    loops.set("owner/repo#9", loop(9, IMPLEMENTER, ""));
    const result = await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(calls).toEqual([`close ${IMPLEMENTER}`, "remove /wt/7"]);
    expect(result.reviewersClosed).toEqual([]);
    expect(loops.has("owner/repo#9")).toBe(false);
  });

  it("answers a worktree removal that threw as kept", async () => {
    removeWorktree.mockRejectedValue(new Error("git missing"));
    expect((await closeImplementer(deps(), entry(), { holdsPlace: true })).worktree).toEqual({ removed: false, reason: "git missing" });
  });

  it("removes no worktree while it is not certain that its session is gone", async () => {
    [IMPLEMENTER, "r-mine"].forEach((session) => leftOver.add(session));
    const result = await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(result).toMatchObject({ implementerClosed: false, reviewersLeft: ["r-mine"], worktree: null });
    expect([removeWorktree, dropWorkspace].some((removed) => removed.mock.calls.length > 0)).toBe(false);
    expect(sessions.has(IMPLEMENTER)).toBe(true);
  });

  it("leaves a worktree that holds the work of the next implementer, though nobody is at it now", async () => {
    isNeeded = true;
    expect((await closeImplementer(deps(), entry())).worktree).toMatchObject({ removed: false });
    expect(removeWorktree).not.toHaveBeenCalled();
  });

  it("closes nothing of one that was absent while something runs in its session", async () => {
    const absent = Object.assign(entry(), { finished: "merged" });
    running.add(absent.session);
    expect(await closeImplementer(deps(), absent, { isAbsent: true })).toMatchObject({ implementerClosed: false, worktree: null });
    expect(calls).toEqual([]);
  });

  it("leaves a worktree the next implementer works in", async () => {
    isTakenOver = true;
    expect((await closeImplementer(deps(), entry(), { holdsPlace: true })).worktree).toMatchObject({ removed: false });
    expect(removeWorktree).not.toHaveBeenCalled();
  });

  it("says that it closes for as long as it does, also when it fails", async () => {
    const seen: string[][] = [];
    removeWorktree.mockImplementation(async () => {
      seen.push([...closing.keys()]);
      throw new Error("git is busy");
    });
    await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(seen).toEqual([["owner/repo#7"]]);
    expect(closing.size).toBe(0);
  });

  it("closes two implementers of one issue one after the other, and holds the issue's place until both are over", async () => {
    const [earlier, later] = [entry({ session: "earlier", finished: "ended" }), entry({ finished: null })];
    sessions = new Map([earlier, later].map((one) => [one.session, one]));
    const seen: unknown[] = [];
    removeWorktree.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      seen.push([...sessions.keys(), closing.has("owner/repo#7")]);
      return { removed: true };
    });
    const both = [closeImplementer(deps(), later, { isForced: true }), closeImplementer(deps(), earlier, { holdsPlace: true })];
    await Promise.all(both);
    expect(seen).toEqual([["earlier", true], [true]]);
    expect(closing.size).toBe(0);
  });

  it("closes one only once when it is asked twice while another of its issue is closed", async () => {
    const [earlier, later] = [entry({ session: "earlier", finished: "ended" }), entry()];
    sessions = new Map([earlier, later].map((one) => [one.session, one]));
    await Promise.all([
      closeImplementer(deps(), later, { holdsPlace: true }),
      closeImplementer(deps(), earlier, { holdsPlace: true }),
      closeImplementer(deps(), earlier, { holdsPlace: true }),
    ]);
    expect(calls.filter((call) => call === "close earlier")).toHaveLength(1);
  });

  it("closes the reviewers it could not close when the implementer is closed again", async () => {
    ["r-mine", IMPLEMENTER].forEach((session) => stillOpen.add(session));
    await closeImplementer(deps(), entry(), { holdsPlace: true });
    expect(noteClosed).toHaveBeenLastCalledWith(expect.anything(), expect.stringContaining("r-mine"));
    const again = sessions.get(IMPLEMENTER) ?? entry();
    // Its review is over: what waited for the round has gone with it.
    expect([...loops.keys()]).toEqual(["owner/repo#10"]);
    stillOpen.delete(IMPLEMENTER);
    expect((await closeImplementer(deps(), again, { holdsPlace: true })).reviewersLeft).toEqual(["r-mine"]);
    expect(noteClosed).toHaveBeenLastCalledWith(expect.anything(), expect.stringContaining("r-mine"));
  });

  it("leaves a reviewer that would not close to the user, who may have opened it again, while something runs in it", async () => {
    ["r-mine", IMPLEMENTER].forEach((session) => stillOpen.add(session));
    const of = entry();
    await closeImplementer(deps(), of);
    stillOpen.clear();
    running.add("r-mine");
    calls = [];
    expect(await closeImplementer(deps(), of)).toMatchObject({ reviewersClosed: [], reviewersLeft: ["r-mine"], implementerClosed: true });
    expect(calls).not.toContain("close r-mine");
  });

  it.each([
    [false, []],
    [true, ["close r-mine"]],
  ])("does so with one that a later round had too, and not by force: %s", async (isForced, closes) => {
    ["r-mine", IMPLEMENTER].forEach((session) => stillOpen.add(session));
    const of = entry();
    await closeImplementer(deps(), of);
    stillOpen.clear();
    loops.set("owner/repo#9", loop(9, IMPLEMENTER, "r-mine"));
    running.add("r-mine");
    calls = [];
    expect((await closeImplementer(deps(), of, { isForced })).reviewersLeft).toEqual(isForced ? [] : ["r-mine"]);
    expect(calls.filter((made) => made === "close r-mine")).toEqual(closes);
  });

  it("ends a reviewer that still runs the first time", async () => {
    running.add("r-mine");
    expect((await closeImplementer(deps(), entry())).reviewersClosed).toEqual(["r-mine"]);
  });

  it("keeps the worktree of a reviewer it closes late while the one after it, in the same, stays open", async () => {
    const inIt = (reviewer: string): ReviewLoop => ({ ...loop(9, IMPLEMENTER, reviewer), workspace: "/review/9" });
    loops.set("owner/repo#9", inIt("r-mine"));
    ["r-mine", IMPLEMENTER].forEach((session) => stillOpen.add(session));
    await closeImplementer(deps(), entry(), { holdsPlace: true });
    loops.set("owner/repo#9", inIt("r-next"));
    stillOpen.delete("r-mine");
    stillOpen.add("r-next");
    dropWorkspace.mockClear();
    const again = () => closeImplementer(deps(), sessions.get(IMPLEMENTER) ?? entry(), { holdsPlace: true });
    expect(await again()).toMatchObject({ reviewersClosed: ["r-mine"], reviewersLeft: ["r-next"] });
    expect(dropWorkspace).not.toHaveBeenCalled();
    stillOpen.clear();
    expect((await again()).reviewersClosed).toEqual(["r-next"]);
    expect(dropWorkspace).toHaveBeenCalledTimes(1);
  });

  it("answers only once what became of it is saved", async () => {
    let save = (): void => undefined;
    noteClosed.mockReturnValue(new Promise((resolve) => (save = resolve)));
    let isOver = false;
    const closing = closeImplementer(deps(), entry(), { holdsPlace: true }).then(() => (isOver = true));
    await vi.waitFor(() => expect(noteClosed).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(isOver).toBe(false);
    save();
    await closing;
  });

  it("holds the place through a second close that was asked for while the first one failed", async () => {
    const seen: unknown[] = [];
    dropWorkspace.mockImplementation(async () => void seen.push([...leaving.values()]));
    stillOpen.add(IMPLEMENTER);
    const working = entry({ finished: null });
    sessions.set(IMPLEMENTER, working);
    const both = [closeImplementer(deps(), working, { isForced: true }), closeImplementer(deps(), working, { isForced: true })];
    loops.set("owner/repo#9", loop(9, IMPLEMENTER, "r-mine"));
    await both[0];
    loops.set("owner/repo#11", loop(11, IMPLEMENTER, "r-mine"));
    await both[1];
    expect(seen.length).toBeGreaterThan(1);
    expect(seen).toEqual(seen.map(() => ["owner/repo#7"]));
    expect([working.finished, leaving.size]).toEqual([null, 0]);
  });

  it("closes nothing of one whose work is about to go on, by force neither", async () => {
    goesOnIn = IMPLEMENTER;
    sessions.set(IMPLEMENTER, entry({ finished: "ended" }));
    expect(await call({ session: IMPLEMENTER, force: true })).toContain("the queue goes on with it");
    expect([calls, sessions.has(IMPLEMENTER)]).toEqual([[], true]);
  });

  it("holds the place of one that was at work until its close is over, and takes none for one that had ended", async () => {
    const seen: unknown[] = [];
    dropWorkspace.mockImplementation(async () => void seen.push([...leaving.values()]));
    stillOpen.add(IMPLEMENTER);
    sessions.set(IMPLEMENTER, entry({ finished: null }));
    await call({ session: IMPLEMENTER, force: true });
    loops.set("owner/repo#9", loop(9, IMPLEMENTER, "r-mine"));
    sessions.set(IMPLEMENTER, entry({ finished: "ended" }));
    await call({ session: IMPLEMENTER });
    expect(seen).toEqual([["owner/repo#7"], []]);
    expect(leaving.size).toBe(0);
  });

  it("keeps what an earlier close left in the list when the user has opened it again", async () => {
    loops.clear();
    running.add(IMPLEMENTER);
    expect((await closeImplementer(deps(), entry({ finished: "ended" }), { holdsPlace: true })).kept).toContain("opened it again");
    expect(noteClosed).not.toHaveBeenCalled();
  });

  it("notes a close that broke off, since nobody else may hear of it", async () => {
    const broken = { ...deps(), lookAtSessions: () => Promise.reject(new Error("tmux is gone")) };
    await expect(closeImplementer(broken, entry({ finished: "ended" }), { holdsPlace: true })).rejects.toThrow("tmux is gone");
    expect(noteClosed.mock.calls).toEqual([[entry({ finished: "ended" }), expect.stringContaining("Could not close session")]]);
    expect(sessions.get(IMPLEMENTER)?.finished).toBe("ended");
    expect(closing.size).toBe(0);
  });

  it("records a forced close of one still at work as ended, and one that would not close as still at work", async () => {
    const working = entry({ finished: null });
    const noted: unknown[] = [];
    noteClosed.mockImplementation(async (of) => void noted.push(of.finished));
    stillOpen.add(IMPLEMENTER);
    await closeImplementer(deps(), working, { holdsPlace: true });
    expect([sessions.get(IMPLEMENTER)?.finished, ...noted]).toEqual([null, null]);
    stillOpen.delete(IMPLEMENTER);
    await closeImplementer(deps(), working, { holdsPlace: true });
    expect(noted).toEqual([null, "ended"]);
  });
});

interface Req {
  body: unknown;
  get(name: string): string | undefined;
}
type Handler = (req: Req, res: { json: (body: { message?: string }) => void }) => unknown;

function route(): Handler {
  let handler: Handler | undefined;
  const app = { post: (_path: string, h: Handler) => (handler = h) } as unknown as Express;
  mountIssueSessionCloseRoute(app, deps());
  if (!handler) throw new Error("route not mounted");
  return handler;
}

async function call(body: unknown, caller: string | null = PARENT): Promise<string> {
  let message = "";
  const request: Req = { body, get: (name) => (name.toLowerCase() === SESSION_HEADER ? (caller ?? undefined) : undefined) };
  await route()(request, { json: (answer) => (message = answer.message ?? "") });
  return message;
}

describe("POST /api/plugin/closeIssueSession", () => {
  it("closes a finished implementer for its starter", async () => {
    const message = await call({ session: IMPLEMENTER });
    expect(message).toContain(`owner/repo#7: Closed implementer session ${IMPLEMENTER}.`);
    expect(calls).toContain(`close ${IMPLEMENTER}`);
  });

  it.each<[string, () => unknown, string]>([
    ["was opened again", () => running.add(IMPLEMENTER), "the user has opened it again"],
    ["may have been opened again", () => (canLook = false), "cannot tell now"],
  ])("does not end one that %s while its reviewers were closed", async (_what, meanwhile, said) => {
    const ended = entry({ finished: "ended" });
    sessions.set(IMPLEMENTER, ended);
    dropWorkspace.mockImplementation(async () => void meanwhile());
    expect(await call({ session: IMPLEMENTER })).toContain(said);
    expect(calls).toEqual(["close r-mine"]);
    expect([sessions.get(IMPLEMENTER), closing.size]).toEqual([ended, 0]);
    expect(removeWorktree).not.toHaveBeenCalled();
    expect(noteClosed).not.toHaveBeenCalled();
  });

  it("does not end what the user opened after a close that was not certain of the end", async () => {
    leftOver.add(IMPLEMENTER);
    expect(await call({ session: IMPLEMENTER })).toContain("Could not close");
    leftOver.clear();
    running.add(IMPLEMENTER);
    loops.set("owner/repo#11", loop(11, IMPLEMENTER, "r-theirs"));
    calls = [];
    expect(await call({ session: IMPLEMENTER })).toContain("the user has opened it again");
    expect([calls, loops.has("owner/repo#11")]).toEqual([[], true]);
    running.clear();
    expect(await call({ session: IMPLEMENTER })).toContain("Closed implementer session");
  });

  it("follows one no more that was at work when it was ended, though that was not certain", async () => {
    const atWork = entry({ finished: null });
    sessions.set(IMPLEMENTER, atWork);
    leftOver.add(IMPLEMENTER);
    await call({ session: IMPLEMENTER, force: true });
    expect(sessions.get(IMPLEMENTER)?.finished).toBe("ended");
    expect(noteClosed).toHaveBeenCalledWith(expect.objectContaining({ finished: "ended" }), expect.stringContaining("Could not close"));
  });

  it.each([
    ["tmux did not answer", (): unknown => unanswered.add(IMPLEMENTER)],
    ["it took long to end", (): unknown => slow.add(IMPLEMENTER)],
    ["tmux refused to end it", (): unknown => stillOpen.add(IMPLEMENTER)],
  ])("does not end what the user opened after its work was over and %s", async (_what, given) => {
    given();
    expect(await call({ session: IMPLEMENTER })).toContain("Could not close");
    expect(sessions.get(IMPLEMENTER)?.finished).toBe("merged");
    [unanswered, slow, stillOpen].forEach((these) => these.clear());
    running.add(IMPLEMENTER);
    loops.set("owner/repo#11", loop(11, IMPLEMENTER, "r-theirs"));
    calls = [];
    expect(await call({ session: IMPLEMENTER })).toContain("the user has opened it again");
    expect([calls, loops.has("owner/repo#11")]).toEqual([[], true]);
    running.clear();
    expect(await call({ session: IMPLEMENTER })).toContain("Closed implementer session");
  });

  it("says of one that still takes its time to end that it does", async () => {
    slow.add(IMPLEMENTER);
    await call({ session: IMPLEMENTER });
    expect(await call({ session: IMPLEMENTER })).toContain("has not yet. Try again in a moment");
  });

  it.each([
    ["when tmux did not answer, for then nothing ended it", (): unknown => unanswered.add(IMPLEMENTER)],
    ["and that does not end though it was told to", (): unknown => slow.add(IMPLEMENTER)],
  ])("goes on following one that was at work %s", async (_what, given) => {
    const atWork = entry({ finished: null });
    sessions.set(IMPLEMENTER, atWork);
    given();
    running.add(IMPLEMENTER);
    await call({ session: IMPLEMENTER, force: true });
    expect([sessions.get(IMPLEMENTER), atWork.finished]).toEqual([atWork, null]);
    expect(noteClosed).toHaveBeenCalledWith(expect.objectContaining({ finished: null }), expect.stringContaining("Could not close"));
    expect(removeWorktree).not.toHaveBeenCalled();
    // Nothing of it is the user's, so it is closed the next time.
    atWork.finished = "merged";
    unanswered.clear();
    slow.clear();
    expect(await call({ session: IMPLEMENTER })).toContain("Closed implementer session");
  });

  it("leaves one that would not end the first time to the user while it still runs, and ends it by force", async () => {
    stillOpen.add(IMPLEMENTER);
    running.add(IMPLEMENTER);
    await call({ session: IMPLEMENTER });
    stillOpen.clear();
    expect(await call({ session: IMPLEMENTER })).toContain("The user closes its cell");
    expect(await call({ session: IMPLEMENTER, force: true })).toContain("Closed implementer session");
  });

  it("leaves the reviewers of one that the user has opened again before the close", async () => {
    const ended = entry({ finished: "ended" });
    sessions.set(IMPLEMENTER, ended);
    running.add(IMPLEMENTER);
    const before = new Map(loops);
    expect(await call({ session: IMPLEMENTER })).toContain("the user has opened it again");
    expect(calls).toEqual([]);
    expect(dropWorkspace).not.toHaveBeenCalled();
    expect(loops).toEqual(before);
    expect(sessions.get(IMPLEMENTER)).toBe(ended);
  });

  it.each<[string, Partial<IssueSession>, boolean]>([
    ["it is forced to", { finished: "ended" }, true],
    ["its pull request is over", { finished: "merged" }, false],
  ])("ends one that runs when %s", async (_what, over, force) => {
    sessions.set(IMPLEMENTER, entry(over));
    running.add(IMPLEMENTER);
    expect(await call({ session: IMPLEMENTER, force })).toContain("Closed implementer session");
  });

  it.each<[string, () => unknown]>([
    ["tmux does not answer", () => takeStock.mockResolvedValue("cannot tell yet")],
    ["the saved issues cannot be read", () => takeStock.mockRejectedValue(new Error("cannot tell yet"))],
  ])("closes nothing while %s, since it may run again", async (_what, given) => {
    given();
    expect(await call({ session: IMPLEMENTER })).toContain("cannot tell yet");
    expect(calls).toEqual([]);
    expect(sessions.has(IMPLEMENTER)).toBe(true);
  });

  it("refuses another session, and closes nothing", async () => {
    expect(await call({ session: IMPLEMENTER, force: true }, OTHER)).toContain("another session");
    expect(calls).toEqual([]);
    expect(sessions.has(IMPLEMENTER)).toBe(true);
  });

  it("refuses one still at work, and closes it with force", async () => {
    sessions.set(IMPLEMENTER, entry({ finished: null }));
    expect(await call({ session: IMPLEMENTER })).toContain("still working");
    expect(calls).toEqual([]);
    expect(await call({ session: IMPLEMENTER, force: true })).toContain("Closed implementer session");
  });

  it("finds nothing the second time", async () => {
    await call({ session: IMPLEMENTER });
    expect(await call({ session: IMPLEMENTER })).toContain("already closed");
  });

  it("refuses a malformed request and a caller outside a terminal", async () => {
    expect(await call({ session: "nope" })).toContain("closeIssueSession: `session`");
    expect(await call({ session: IMPLEMENTER }, null)).toContain("only from a MulmoTerminal terminal");
    expect(calls).toEqual([]);
  });
});
