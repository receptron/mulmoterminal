// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { watchCodexActivity as watchRollout, type CodexActivityDeps } from "../../../../server/session/activity/codex-activity-watch.js";
import { ROLLOUT_CHUNK_BYTES, type ReadSlice } from "../../../../server/session/activity/codex-rollout-scan.js";
import type { CodexTurnBoundary } from "../../../../server/agents/codex/codex-activity.js";

type FakeDeps = Omit<CodexActivityDeps, "readRollout"> & { readSlice: ReadSlice };
const watchCodexActivity = ({ readSlice, ...deps }: FakeDeps) => watchRollout({ ...deps, readRollout: (scan) => scan(readSlice) });

const line = (o: unknown) => JSON.stringify(o);
const started = (turnId = "t1") => line({ type: "event_msg", payload: { type: "task_started", turn_id: turnId } }) + "\n";
const complete = (turnId = "t1") => line({ type: "event_msg", payload: { type: "task_complete", turn_id: turnId, last_agent_message: "done" } }) + "\n";

// A fake rollout the test appends to, driving the loop one tick at a time. `sleep`
// resolves immediately, and the loop is stopped by a tick budget rather than a timer.
function harness(initial: string, startAtEnd: boolean, restoreOpenTurn = false) {
  let content = initial;
  let ticks = 0;
  const maxTicks = 12;
  const boundaries: CodexTurnBoundary[] = [];
  const appendAtTick: Map<number, string> = new Map();
  let missing = false;

  const deps: FakeDeps = {
    fileSize: async () => (missing ? null : Buffer.byteLength(content)),
    readSlice: async (from, to) => Buffer.from(content).subarray(from, to).toString(),
    onBoundary: (b) => boundaries.push(b),
    isAlive: () => ticks < maxTicks,
    startAtEnd,
    restoreOpenTurn,
    sleep: async () => {
      ticks += 1;
      const add = appendAtTick.get(ticks);
      if (add !== undefined) content += add;
    },
  };
  return {
    deps,
    boundaries,
    appendAt: (tick: number, text: string) => appendAtTick.set(tick, text),
    setMissing: (v: boolean) => (missing = v),
    run: () => watchCodexActivity(deps),
  };
}

describe("watchCodexActivity", () => {
  it("says the rollout grew for any record, before the boundary in it, and not for what it skipped", async () => {
    const h = harness(started("old"), true, true);
    const told: string[] = [];
    h.deps.onAppended = () => told.push("grew");
    h.deps.onBoundary = (boundary) => told.push(boundary);
    h.appendAt(2, `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`);
    h.appendAt(4, complete("old"));
    await h.run();
    expect(told).toEqual(["started", "grew", "grew", "completed"]);
  });

  it("does not take an emptied rollout for one that grew", async () => {
    const h = harness(started("old"), true);
    const onAppended = vi.fn();
    const sizes = [100, 100, 0];
    await watchCodexActivity({ ...h.deps, fileSize: async () => sizes.shift() ?? 0, readSlice: async (from, to) => "x".repeat(to - from), onAppended });
    expect(onAppended).not.toHaveBeenCalled();
  });

  it.each([
    ["on a reattach, once it is known where it starts", true, ["size", "skipping"]],
    ["not on a cold resume", false, ["size"]],
  ])("says it passes over what is there %s", async (_name, restoreOpenTurn, expected) => {
    const h = harness(started("old"), true, restoreOpenTurn);
    const told: string[] = [];
    const { fileSize } = h.deps;
    await watchCodexActivity({ ...h.deps, fileSize: () => (told.push("size"), fileSize()), onSkipping: () => told.push("skipping") });
    expect(told.slice(0, expected.length)).toEqual(expected);
    expect(told.filter((what) => what === "skipping")).toHaveLength(expected.length - 1);
  });

  it("reports the boundaries appended while it runs", async () => {
    const h = harness("", false);
    h.appendAt(1, started());
    h.appendAt(3, complete());
    await h.run();
    expect(h.boundaries).toEqual(["started", "completed"]);
  });

  it("reads a fresh session's existing content, so its first turn isn't missed", async () => {
    const h = harness(started(), false);
    await h.run();
    expect(h.boundaries).toEqual(["started"]);
  });

  it("does NOT replay a resumed rollout's history", async () => {
    // The regression this guards: starting a resumed session at offset 0 would re-report
    // every past turn and leave the cell flagged from history rather than from now.
    const h = harness(started("old") + complete("old"), true);
    await h.run();
    expect(h.boundaries).toEqual([]);
  });

  it("still reports a resumed session's NEW turns", async () => {
    const h = harness(started("old") + complete("old"), true);
    h.appendAt(2, started("new"));
    h.appendAt(4, complete("new"));
    await h.run();
    expect(h.boundaries).toEqual(["started", "completed"]);
  });

  // The reattach case (#1538 review): the process behind the file is still RUNNING, so a turn
  // the skipped content leaves open is what it is doing right now — without restoring it the
  // cell sits idle until the turn's END arrives. The end itself then comes off the tail.
  it("restores a turn the skipped content leaves open, then tails its end", async () => {
    const h = harness(started("mid"), true, true);
    h.appendAt(3, complete("mid"));
    await h.run();
    expect(h.boundaries).toEqual(["started", "completed"]);
  });

  // A trailing COMPLETED is history, not state: re-reporting it would re-flag the cell (and
  // re-push) for a turn finished before the restart — the replay startAtEnd exists to prevent.
  it("restores nothing when the skipped content's last turn is closed", async () => {
    const h = harness(started("old") + complete("old"), true, true);
    await h.run();
    expect(h.boundaries).toEqual([]);
  });

  // The writer is still alive at reattach, so the snapshot can land MID-record. The torn
  // record must ride the pending fragment into the tail: judged as a line at restore time, a
  // torn task_complete is ignored there AND unparseable from its suffix alone on the first
  // poll — the completion is lost for good and the restored working flag sticks (#1538 review).
  it("assembles a completion record torn by the reattach snapshot, instead of losing it", async () => {
    const torn = complete("mid");
    const h = harness(started("mid") + torn.slice(0, 25), true, true);
    h.appendAt(2, torn.slice(25));
    await h.run();
    expect(h.boundaries).toEqual(["started", "completed"]);
  });

  it.each([
    ["is not over when the record behind that end is the start of the next turn", started("new"), [], ["started"]],
    ["is over when that record is of no turn", `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`, ["completed"], []],
    ["stays as it is while that record is not whole", null, [], []],
  ])("a turn the skipped content ends %s", async (_what, behind, ended, boundaries) => {
    const skipped: CodexTurnBoundary[] = [];
    const torn = behind ?? started("new");
    const h = harness(complete("old") + torn.slice(0, 25), true, true);
    if (behind) h.appendAt(2, torn.slice(25));
    await watchCodexActivity({ ...h.deps, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(skipped).toEqual(ended);
    expect(h.boundaries).toEqual(boundaries);
  });

  it("keeps an end waiting through one torn record after another", async () => {
    const skipped: CodexTurnBoundary[] = [];
    const count = `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`;
    const next = started("new");
    const h = harness(complete("old") + count.slice(0, 20), true, true);
    h.appendAt(2, count.slice(20) + next.slice(0, 25));
    h.appendAt(3, next.slice(25));
    h.appendAt(4, count);
    await watchCodexActivity({ ...h.deps, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(skipped).toEqual([]);
    expect(h.boundaries).toEqual(["started"]);
  });

  it("says nothing of the skipped content when the session was attached anew while it was read", async () => {
    const skipped: CodexTurnBoundary[] = [];
    let isAlive = true;
    const { deps } = harness(started("old") + complete("old"), true, true);
    const readSlice: ReadSlice = async (from, to) => {
      isAlive = false;
      return deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...deps, readSlice, isAlive: () => isAlive, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(skipped).toEqual([]);
  });

  it("leaves a held end alone when the session was attached anew while more was read", async () => {
    const skipped: CodexTurnBoundary[] = [];
    let isAlive = true;
    const count = `${JSON.stringify({ type: "event_msg", payload: { type: "token_count" } })}\n`;
    const h = harness(complete("old") + count.slice(0, 20), true, true);
    h.appendAt(2, count.slice(20));
    const readSlice: ReadSlice = async (from, to) => {
      isAlive = from === 0;
      return h.deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...h.deps, readSlice, isAlive: () => isAlive, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(skipped).toEqual([]);
  });

  // The watcher that takes its place skips the file as it is by then, so nobody else would report this end.
  it("reports an end that was being read when its client was lost", async () => {
    let isAlive = true;
    const h = harness("", false);
    h.appendAt(1, started());
    h.appendAt(2, complete());
    let reads = 0;
    const readSlice: ReadSlice = async (from, to) => {
      reads += 1;
      isAlive = reads < 2;
      return h.deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...h.deps, readSlice, isAlive: () => isAlive });
    expect(h.boundaries).toEqual(["started", "completed"]);
    expect(reads).toBe(2);
  });

  it("does not say the rollout grew once its client was lost during the read", async () => {
    let isAlive = true;
    const h = harness("", false);
    h.appendAt(1, complete());
    let grew = 0;
    const readSlice: ReadSlice = async (from, to) => {
      isAlive = false;
      return h.deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...h.deps, readSlice, isAlive: () => isAlive, onAppended: () => (grew += 1) });
    expect(grew).toBe(0);
    expect(h.boundaries).toEqual(["completed"]);
  });

  // The read finds less than the size said, and by the next poll the file has grown past that size again.
  it.each([
    ["the skipped content", { initial: "\n".repeat(1000), atFirstPoll: null, failAt: 1, isReattach: true }, ["started"]],
    ["what came since", { initial: "", atFirstPoll: "\n".repeat(1000), failAt: 1, isReattach: false }, ["started"]],
    ["a file that restarted", { initial: "\n".repeat(1000), atFirstPoll: "\n", failAt: 2, isReattach: true }, ["started"]],
  ])("reads %s again when the file got shorter under the read", async (_what, { initial, atFirstPoll, failAt, isReattach }, expected) => {
    let content = initial;
    let reads = 0;
    let ticks = 0;
    const boundaries: CodexTurnBoundary[] = [];
    await watchCodexActivity({
      fileSize: async () => Buffer.byteLength(content),
      readSlice: async (from, to) => {
        reads += 1;
        if (reads !== failAt) return Buffer.from(content).subarray(from, to).toString();
        content = started() + "\n".repeat(2000);
        return null;
      },
      onBoundary: (boundary) => boundaries.push(boundary),
      isAlive: () => ticks < 6,
      startAtEnd: isReattach,
      restoreOpenTurn: isReattach,
      sleep: async () => {
        ticks += 1;
        if (ticks === 1) content = atFirstPoll ?? content;
      },
    });
    expect(boundaries).toEqual(expected);
  });

  it("replays nothing of a file cut short while it was read backwards", async () => {
    // Inside the last chunk, so that every read after the cut is one the file still holds.
    const cutTo = complete("old") + "\n".repeat(ROLLOUT_CHUNK_BYTES);
    const h = harness(cutTo + "\n".repeat(ROLLOUT_CHUNK_BYTES / 2) + started("new").slice(0, 25), true, true);
    const skipped: CodexTurnBoundary[] = [];
    let isCut = false;
    const now = (content: number) => (isCut ? Buffer.byteLength(cutTo) : content);
    const readSlice: ReadSlice = async (from, to) => {
      if (to > now(Infinity)) return null;
      const slice = await h.deps.readSlice(from, to);
      isCut = true;
      return slice;
    };
    const fileSize = async () => now((await h.deps.fileSize()) ?? 0);
    await watchCodexActivity({ ...h.deps, readSlice, fileSize, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(h.boundaries).toEqual([]);
    expect(skipped).toEqual(["completed"]);
  });

  it("takes an end written while the skipped content was read again as news", async () => {
    const skipped: CodexTurnBoundary[] = [];
    let reads = 0;
    const h = harness(started("old"), true, true);
    h.appendAt(1, complete("old"));
    const readSlice: ReadSlice = async (from, to) => {
      reads += 1;
      return reads === 1 ? null : h.deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...h.deps, readSlice, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(h.boundaries).toEqual(["started", "completed"]);
    expect(skipped).toEqual([]);
  });

  it("goes on from the end of a file that stays shorter than it was", async () => {
    let content = "\n".repeat(1000);
    let ticks = 0;
    const boundaries: CodexTurnBoundary[] = [];
    await watchCodexActivity({
      fileSize: async () => Buffer.byteLength(content),
      readSlice: async (from, to) => {
        if (ticks === 0) content = "\n";
        return to > content.length ? null : content.slice(from, to);
      },
      onBoundary: (boundary) => boundaries.push(boundary),
      isAlive: () => ticks < 6,
      startAtEnd: true,
      restoreOpenTurn: true,
      sleep: async () => {
        ticks += 1;
        if (ticks === 3) content += complete("new");
      },
    });
    expect(boundaries).toEqual(["completed"]);
  });

  it("does not report a held end once the file got shorter under a read", async () => {
    const skipped: CodexTurnBoundary[] = [];
    let reads = 0;
    const h = harness(complete("old") + started("new").slice(0, 20), true, true);
    h.appendAt(2, "\n");
    h.appendAt(3, "\n");
    const readSlice: ReadSlice = async (from, to) => {
      reads += 1;
      return reads === 2 ? null : h.deps.readSlice(from, to);
    };
    await watchCodexActivity({ ...h.deps, readSlice, onSkippedEnd: (boundary) => skipped.push(boundary) });
    expect(reads).toBeGreaterThan(2);
    expect(skipped).toEqual([]);
  });

  it("joins a record split across two polls", async () => {
    const whole = complete();
    const h = harness("", false);
    h.appendAt(1, whole.slice(0, 20));
    h.appendAt(2, whole.slice(20));
    await h.run();
    expect(h.boundaries).toEqual(["completed"]);
  });

  it("waits without failing while the rollout does not exist yet", async () => {
    const h = harness("", false);
    h.setMissing(true);
    h.appendAt(2, started());
    await h.run();
    expect(h.boundaries).toEqual([]); // never readable, so nothing reported — and no throw
  });

  it("starts a resumed session at 0 when the rollout isn't on disk yet", async () => {
    const h = harness("", true);
    h.appendAt(1, started());
    await h.run();
    expect(h.boundaries).toEqual(["started"]);
  });

  it("stops once the session is gone", async () => {
    let alive = true;
    const boundaries: CodexTurnBoundary[] = [];
    let content = "";
    const deps: FakeDeps = {
      fileSize: async () => Buffer.byteLength(content),
      readSlice: async (from, to) => Buffer.from(content).subarray(from, to).toString(),
      onBoundary: (b) => boundaries.push(b),
      isAlive: () => alive,
      startAtEnd: false,
      sleep: async () => {
        alive = false; // the pty went away during the wait
        content += started();
      },
    };
    await watchCodexActivity(deps);
    expect(boundaries).toEqual([]);
  });
});

describe("a rollout too large for one read", () => {
  const big = `${JSON.stringify({ type: "response_item", payload: { text: "x".repeat(1000) } })}\n`.repeat((3 * ROLLOUT_CHUNK_BYTES) / 1000);

  it.each([
    ["what a reattach passes over", started() + big, ""],
    ["what one poll finds", "\n", started() + big],
  ])("is asked for in chunks: %s", async (_what, initial, appended) => {
    const h = harness(initial, true, true);
    h.appendAt(1, appended);
    const asked: number[] = [];
    await watchCodexActivity({ ...h.deps, readSlice: (from, to) => (asked.push(to - from), h.deps.readSlice(from, to)) });
    expect(h.boundaries).toEqual(["started"]);
    expect(Math.max(...asked)).toBe(ROLLOUT_CHUNK_BYTES);
  });
});

describe("watcher lifetime", () => {
  it("reports nothing more once its pty has been replaced", async () => {
    // The regression this guards: binding the tail to `ptys.has(id)` rather than to the
    // pty itself. A session reaped and respawned under the SAME id within one poll would
    // leave the old tail alive next to the new one, reporting every boundary twice.
    const ownPty = { id: 1 };
    let current: { id: number } | undefined = ownPty;
    const boundaries: CodexTurnBoundary[] = [];
    let content = "";
    let ticks = 0;
    await watchCodexActivity({
      fileSize: async () => Buffer.byteLength(content),
      readSlice: async (from, to) => Buffer.from(content).subarray(from, to).toString(),
      onBoundary: (b) => boundaries.push(b),
      isAlive: () => current === ownPty,
      startAtEnd: false,
      sleep: async () => {
        ticks += 1;
        if (ticks === 1) current = { id: 2 }; // reaped and respawned under the same id
        content += started();
      },
    });
    expect(boundaries).toEqual([]);
  });
});
