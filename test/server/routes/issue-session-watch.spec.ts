// @vitest-environment node
// The watch over startIssueSession's implementers (#3413): what must not happen is a finished one
// still holding a place, the same block told twice, a line typed into a starter that is gone, or one
// implementer's failure stopping the look at the others.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { startIssueSessionWatch, tellStarter, watchIssueSessions, type IssueSessionWatchDeps } from "../../../server/routes/issue-session-watch.js";
import { followInstead, type IssueSession } from "../../../server/routes/issueSessions.js";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";

const entry = (session: string, issue: number, parent: string | null = "parent"): IssueSession => ({
  session,
  parent,
  repo: "owner/repo",
  issue,
  agent: "claude",
  worktree: `/wt/${issue}`,
  branch: `issue/${issue}`,
  startedAtMs: 0,
  finished: null,
  blockedTold: false,
  prUnreadable: 0,
});

let sessions: Map<string, IssueSession>;
let running: Set<string>;
let prs: Map<string, BranchPr | null>;
let blockedSessions: Set<string>;
let canLook: boolean;
const tellHeld = vi.fn<IssueSessionWatchDeps["tellHeld"]>();
const deliver = vi.fn<IssueSessionWatchDeps["deliver"]>();
const prOf = vi.fn<IssueSessionWatchDeps["prOf"]>();
const noteEnded = vi.fn<IssueSessionWatchDeps["noteEnded"]>();
const closeFinished = vi.fn<IssueSessionWatchDeps["closeFinished"]>();

function deps(): IssueSessionWatchDeps {
  return {
    sessions,
    isRunning: (session) => running.has(session),
    lookAtSessions: async () => canLook,
    prOf,
    blocked: async (session) => blockedSessions.has(session),
    deliver,
    tellHeld,
    noteEnded,
    closeFinished,
  };
}

const told = (): Array<[string, string]> => deliver.mock.calls.map(([parent, text]) => [parent, text]);
const toldHeld = (): Array<[string, string, string]> => tellHeld.mock.calls.map(([{ to, about, text }]) => [to, about, text]);

beforeEach(() => {
  sessions = new Map([
    ["s-1", entry("s-1", 7)],
    ["s-2", entry("s-2", 8)],
  ]);
  running = new Set(["parent", "s-1", "s-2"]);
  prs = new Map();
  [blockedSessions, canLook] = [new Set(), true];
  tellHeld.mockReset();
  tellHeld.mockImplementation(async () => undefined);
  deliver.mockReset();
  deliver.mockImplementation(async () => undefined);
  prOf.mockReset();
  prOf.mockImplementation(async (_repo, branch) => prs.get(branch) ?? null);
  noteEnded.mockReset();
  noteEnded.mockResolvedValue(true);
  closeFinished.mockReset();
  closeFinished.mockImplementation(async (closing) => `Closed implementer session ${closing.session}.`);
});

describe("watchIssueSessions", () => {
  it("follows one the issue queue started, and tells nobody", async () => {
    sessions = new Map([["s-1", entry("s-1", 7, null)]]);
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    prs.set("issue/7", { number: 3, state: "MERGED" });
    await watchIssueSessions(deps());
    expect(sessions.get("s-1")?.finished).toBe("merged");
    expect(closeFinished).toHaveBeenCalledTimes(1);
    expect([told(), toldHeld()]).toEqual([[], []]);
  });

  it("takes none for ended while nothing says which sessions run", async () => {
    [running, canLook] = [new Set(), false];
    await watchIssueSessions(deps());
    expect([...sessions.values()].map(({ finished }) => finished)).toEqual([null, null]);
    canLook = true;
    await watchIssueSessions(deps());
    expect(sessions.get("s-1")?.finished).toBe("ended");
  });

  it("tells the starter nothing while its implementers work", async () => {
    prs.set("issue/7", { number: 9, state: "OPEN" });
    await watchIssueSessions(deps());
    expect(deliver).not.toHaveBeenCalled();
  });

  // #3440: the lookup is told when the implementer started, so an earlier attempt's PR is not its answer.
  it("asks for the branch's PR since the implementer started", async () => {
    const started = sessions.values().next().value;
    if (started === undefined) throw new Error("no implementer");
    started.startedAtMs = 1234;
    await watchIssueSessions(deps());
    expect(prOf).toHaveBeenCalledWith(started.repo, started.branch, 1234);
  });

  it("records a merge, frees its place, tells the starter once, and stops looking at it", async () => {
    prs.set("issue/7", { number: 9, state: "MERGED" });
    await watchIssueSessions(deps());
    expect(sessions.get("s-1")?.finished).toBe("merged");
    expect(told()).toEqual([["parent", expect.stringContaining("PR #9 was merged; start the next issue if one is left and a place is free.")]]);
    prOf.mockClear();
    await watchIssueSessions(deps());
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(prOf.mock.calls.map(([, branch]) => branch)).toEqual(["issue/8"]);
  });

  it("says no more that one ended once its work goes on in the same session", async () => {
    running.delete("s-1");
    deliver.mockReturnValueOnce(new Promise(() => undefined));
    const first = entry("s-1", 7);
    sessions.set("s-1", first);
    await watchIssueSessions(deps());
    const isOver = deliver.mock.calls[0]?.[2];
    expect(isOver?.()).toBe(false);
    sessions.delete("s-1");
    expect(isOver?.()).toBe(false);
    followInstead(sessions, entry("s-1", 7));
    sessions.delete("s-1");
    expect(isOver?.()).toBe(true);
  });

  it("keeps nothing of what was said, and says nothing of one whose work went on meanwhile", async () => {
    running.delete("s-1");
    sessions.set("s-1", entry("s-1", 7));
    await watchIssueSessions(deps());
    await new Promise(setImmediate);
    followInstead(sessions, entry("s-1", 7));
    expect(deliver.mock.calls[0]?.[2]()).toBe(false);
    tellStarter(deps(), entry("s-1", 7), { kind: "ended", pr: null }, "");
    expect(deliver.mock.calls.at(-1)?.[2]()).toBe(true);
  });

  it("notes that a session ended before its pull request did, and nothing for one that it closes", async () => {
    prs.set("issue/7", { number: 9, state: "CLOSED" });
    running.delete("s-2");
    const order: string[] = [];
    noteEnded.mockImplementation(async (entry) => order.push(`ended ${entry.session}`) > 0);
    closeFinished.mockImplementation(async (entry) => {
      order.push(`close ${entry.session}`);
      return "";
    });
    await watchIssueSessions(deps());
    expect(order.sort()).toEqual(["close s-1", "ended s-2"]);
  });

  it("tells the starter of an end only once that is saved", async () => {
    running.delete("s-2");
    let save = (): void => undefined;
    noteEnded.mockReturnValue(new Promise((resolve) => (save = () => resolve(true))));
    const looking = watchIssueSessions(deps());
    await vi.waitFor(() => expect(noteEnded).toHaveBeenCalled());
    expect(deliver).not.toHaveBeenCalled();
    save();
    await looking;
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("leaves an end that a server going down did not note to the next one", async () => {
    running.delete("s-2");
    noteEnded.mockResolvedValue(false);
    await watchIssueSessions(deps());
    expect(deliver).not.toHaveBeenCalled();
  });

  it("does not finish an ended implementer on a pass gh could not answer, and sees its merge later", async () => {
    running.delete("s-2");
    prOf.mockImplementation(async (_repo, branch) => (branch === "issue/8" ? "unreadable" : null));
    await watchIssueSessions(deps());
    expect(sessions.get("s-2")?.finished).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
    prOf.mockImplementation(async (_repo, branch) => (branch === "issue/8" ? { number: 11, state: "MERGED" } : null));
    await watchIssueSessions(deps());
    expect(sessions.get("s-2")?.finished).toBe("merged");
    expect(told()[0]?.[1]).toContain("PR #11 was merged");
  });

  it("records an implementer whose session ended", async () => {
    running.delete("s-2");
    await watchIssueSessions(deps());
    expect(sessions.get("s-2")?.finished).toBe("ended");
    expect(told()[0]?.[1]).toContain("owner/repo#8 (session s-2): its session ended");
  });

  it("tells a stop on the user once while it lasts, and does not finish the implementer", async () => {
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    await watchIssueSessions(deps());
    expect(toldHeld()).toEqual([["parent", "s-1", expect.stringContaining("is waiting for the user in its cell")]]);
    expect(sessions.get("s-1")?.finished).toBeNull();
    blockedSessions.delete("s-1");
    await watchIssueSessions(deps());
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    expect(tellHeld).toHaveBeenCalledTimes(2);
    expect(tellHeld.mock.calls.map(([{ over }]) => over())).toEqual([true, false]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it.each([
    ["is seen at work again", () => void blockedSessions.delete("s-1")],
    ["had its PR merged", () => void prs.set("issue/7", { number: 9, state: "MERGED" })],
    ["ended", () => void running.delete("s-1")],
    ["was closed by its starter", () => void sessions.delete("s-1")],
    ["has a starter no more", () => void running.delete("parent")],
  ])("takes the notice of a stop back once the implementer %s", async (_what, happen) => {
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    const over = tellHeld.mock.calls[0]?.[0].over;
    expect(over?.()).toBe(false);
    happen();
    await watchIssueSessions(deps());
    expect(over?.()).toBe(true);
  });

  it("takes the notice back as soon as the implementer's session is gone, without another look", async () => {
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    const over = tellHeld.mock.calls[0]?.[0].over;
    expect(over?.()).toBe(false);
    running.delete("s-1");
    expect(over?.()).toBe(true);
  });

  it("tells the next stop when the first was answered before it could be told", async () => {
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    tellHeld.mock.calls[0]?.[0].answered();
    await watchIssueSessions(deps());
    expect(tellHeld).toHaveBeenCalledTimes(2);
    // Said once more by the first, it is not about the second.
    tellHeld.mock.calls[0]?.[0].answered();
    await watchIssueSessions(deps());
    expect(tellHeld).toHaveBeenCalledTimes(2);
  });

  // The place is the machine's: it is given back even when nobody is left to hear about it.
  it("still follows the implementers of a starter that is gone, and the line knows the starter is gone", async () => {
    running.delete("parent");
    prs.set("issue/7", { number: 9, state: "MERGED" });
    await watchIssueSessions(deps());
    expect(sessions.get("s-1")?.finished).toBe("merged");
    const ended = deliver.mock.calls[0]?.[2];
    expect(ended?.()).toBe(true);
    running.add("parent");
    expect(ended?.()).toBe(false);
  });

  it("tells that one ended also when the user has opened it again, since nothing else frees its place for the starter", async () => {
    running.delete("s-1");
    prs.set("issue/8", { number: 10, state: "MERGED" });
    await watchIssueSessions(deps());
    const isOver = (issue: string): boolean | undefined => deliver.mock.calls.find(([, text]) => text.includes(issue))?.[2]();
    expect([isOver("#7"), isOver("#8")]).toEqual([false, false]);
    running.add("s-1");
    expect([isOver("#7"), isOver("#8")]).toEqual([false, false]);
  });

  it("closes an implementer once its PR is merged or closed, and says so in the line", async () => {
    prs.set("issue/7", { number: 9, state: "MERGED" });
    prs.set("issue/8", { number: 10, state: "CLOSED" });
    await watchIssueSessions(deps());
    expect(closeFinished.mock.calls.map(([closing]) => closing.session).sort()).toEqual(["s-1", "s-2"]);
    expect(told().map(([, text]) => text)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/was merged; .* Closed implementer session s-1\.$/),
        expect.stringMatching(/Closed implementer session s-2\.$/),
      ]),
    );
  });

  it("leaves an implementer whose session ended, or that is waiting, for the starter to close", async () => {
    running.delete("s-2");
    blockedSessions.add("s-1");
    await watchIssueSessions(deps());
    expect(closeFinished).not.toHaveBeenCalled();
  });

  it("still tells the starter about the merge when the close throws", async () => {
    prs.set("issue/7", { number: 9, state: "MERGED" });
    closeFinished.mockRejectedValue(new Error("tmux gone"));
    await watchIssueSessions(deps());
    expect(told()[0]?.[1]).toContain("was merged; start the next issue if one is left and a place is free. Could not close it: tmux gone.");
  });

  it("says nothing about an implementer closeIssueSession closed while gh was asked", async () => {
    prOf.mockImplementation(async (_repo, branch) => {
      if (branch === "issue/7") sessions.delete("s-1");
      return { number: 9, state: "MERGED" };
    });
    await watchIssueSessions(deps());
    expect(
      told()
        .map(([, text]) => text)
        .some((text) => text.includes("s-1")),
    ).toBe(false);
  });

  it("says nothing about one that closeIssueSession ended while gh was asked, though not for certain", async () => {
    prOf.mockImplementation(async (_repo, branch) => {
      const one = sessions.get("s-1");
      if (branch !== "issue/7" || one === undefined) return null;
      one.finished = "ended";
      return { number: 9, state: "MERGED" };
    });
    await watchIssueSessions(deps());
    expect(sessions.get("s-1")?.finished).toBe("ended");
    expect([told(), closeFinished.mock.calls]).toEqual([[], []]);
  });

  it("keeps looking at the others when one look fails, or a delivery throws", async () => {
    // A gh that threw outright, not one that answered nothing readable.
    prOf.mockImplementation(async (_repo, branch) => {
      if (branch === "issue/7") throw new Error("gh down");
      return { number: 10, state: "CLOSED" };
    });
    deliver.mockImplementation(async () => {
      throw new Error("pty gone");
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await watchIssueSessions(deps());
    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(2));
    errors.mockRestore();
    expect(sessions.get("s-1")?.finished).toBeNull();
    expect(sessions.get("s-2")?.finished).toBe("closed");
  });
});

describe("startIssueSessionWatch", () => {
  // A slow gh must not stack passes: the next look is scheduled when one ENDS, not on a fixed beat.
  it("starts the next pass only after the one before it finished", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => undefined;
      prOf.mockImplementation(
        () =>
          new Promise<null>((resolve) => {
            release = () => resolve(null);
          }),
      );
      sessions = new Map([["s-1", entry("s-1", 7)]]);
      startIssueSessionWatch(deps(), 10);
      expect(prOf).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10);
      expect(prOf).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(prOf).toHaveBeenCalledTimes(1);
      release();
      await vi.advanceTimersByTimeAsync(9);
      expect(prOf).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(prOf).toHaveBeenCalledTimes(2);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
