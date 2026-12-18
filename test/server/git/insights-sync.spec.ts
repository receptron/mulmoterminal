// @vitest-environment node
import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsIssue, type InsightsPr, type InsightsStore } from "../../../common/repoInsights";
import {
  applyWalk,
  storeAfter,
  createInsightsSyncer,
  syncInsights,
  walkUpdatedSince,
  type InsightsSyncDeps,
  type PageFetcher,
  type WalkResult,
} from "../../../server/git/insights-sync";
import type { InsightsNode } from "../../../server/git/insights-parse";
import { storeRevision } from "../../../server/git/insights-store";

const issue = (number: number): InsightsIssue => ({
  number,
  title: `fix: ${String(number)}`,
  state: "OPEN",
  createdAt: "2026-01-01T00:00:00Z",
  closedAt: null,
  labels: [],
  mentionsRegression: false,
  truncated: false,
});
const node = (number: number, updatedAt: string): InsightsNode<InsightsIssue> => ({ record: issue(number), updatedAt });

/** Pages served in order by cursor: page i is asked for with cursor `c<i>` (the first with null). */
function pages<T>(
  served: InsightsNode<T>[][],
  failAt: number | null = null,
  totalCount = served.flat().length,
): { fetch: PageFetcher<T>; asked: (string | null)[] } {
  const asked: (string | null)[] = [];
  const fetch: PageFetcher<T> = async (_repo, after) => {
    asked.push(after);
    const index = after === null ? 0 : Number(after.slice(1));
    if (index === failAt) return { ok: false, error: "HTTP 502" };
    const hasNextPage = index < served.length - 1;
    return { ok: true, page: { nodes: served[index] ?? [], hasNextPage, endCursor: hasNextPage ? `c${String(index + 1)}` : null, totalCount } };
  };
  return { fetch, asked };
}

describe("walkUpdatedSince", () => {
  const served = [[node(5, "2026-03-05"), node(4, "2026-03-04")], [node(3, "2026-03-03"), node(2, "2026-03-02")], [node(1, "2026-03-01")]];

  it("walks every page on a first sync", async () => {
    const { fetch, asked } = pages(served);
    const walk = await walkUpdatedSince(fetch, "o/r", null);
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4, 3, 2, 1]);
    expect(walk.complete).toBe(true);
    expect(walk.full).toBe(true);
    expect(walk.totalCount).toBe(5);
    expect(asked).toEqual([null, "c1", "c2"]);
  });

  it("stops at the first node older than the mark, keeping the ones that equal it", async () => {
    const { fetch, asked } = pages(served);
    const walk = await walkUpdatedSince(fetch, "o/r", "2026-03-03");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4, 3]);
    expect(walk.complete).toBe(true);
    expect(asked).toEqual([null, "c1"]);
  });

  // A cursor served twice would walk the same page forever, or end early calling itself whole.
  it("stops, incomplete, when GitHub hands back a cursor it already gave", async () => {
    const fetch: PageFetcher<InsightsIssue> = async (_repo, after) => ({
      ok: true,
      page: { nodes: [node(after === null ? 2 : 1, "2026-03-01")], hasNextPage: true, endCursor: "same", totalCount: 2 },
    });
    const walk = await walkUpdatedSince(fetch, "o/r", null);
    expect(walk.complete).toBe(false);
    expect(walk.error).toContain("same page");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([2, 1]);
  });

  it("keeps what it read and reports incomplete when a page fails", async () => {
    const { fetch } = pages(served, 1);
    const walk = await walkUpdatedSince(fetch, "o/r", null);
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4]);
    expect(walk.complete).toBe(false);
    expect(walk.error).toBe("HTTP 502");
  });
});

const walked = <T>(nodes: InsightsNode<T>[], over: Partial<WalkResult<T>> = {}): WalkResult<T> => ({
  nodes,
  full: false,
  complete: true,
  totalCount: null,
  error: null,
  ...over,
});

describe("applyWalk", () => {
  const stored = { "1": issue(1), "2": issue(2), "3": issue(3) };

  // An issue deleted or transferred away never shows up in an incremental walk again; a walk of
  // everything is the only thing that can drop it.
  it("replaces the records with a complete walk of everything", () => {
    const applied = applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03"), node(1, "2026-03-01")], { full: true, totalCount: 2 }));
    expect(Object.keys(applied.records)).toEqual(["1", "3"]);
    expect(applied.mark).toBe("2026-03-03");
  });

  it("adds to the records when the walk of everything did not finish", () => {
    const applied = applyWalk(stored, null, walked([node(9, "2026-03-09")], { full: true, complete: false }));
    expect(Object.keys(applied.records)).toEqual(["1", "2", "3", "9"]);
    expect(applied.mark).toBeNull();
  });

  it("drops the mark when an incremental walk leaves a count GitHub does not have, so the next walk is whole", () => {
    expect(applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 2 })).mark).toBeNull();
    expect(applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3 })).mark).toBe("2026-03-03");
    // No count to compare is not taken as agreement: the walk is redone whole.
    expect(applyWalk(stored, "2026-03-01", walked([], { totalCount: null })).mark).toBeNull();
  });

  // Newest first, so the first copy of an item that moved while the pages were read is the newer one.
  it("keeps the first copy of an item that appears twice", () => {
    const newer = { record: { ...issue(4), state: "CLOSED" }, updatedAt: "2026-03-05" };
    const applied = applyWalk({}, null, walked([newer, node(4, "2026-03-01")], { full: true }));
    expect(applied.records["4"]?.state).toBe("CLOSED");
  });
});

describe("applyWalk consistency", () => {
  const stored = { "1": issue(1), "2": issue(2), "3": issue(3) };

  // A full walk that saw fewer than GitHub counts missed something (an item moved past it, or a
  // duplicate hid one), so it must not stand in for the stored history.
  it("keeps the stored records beside a full walk that counts short", () => {
    const applied = applyWalk(stored, null, walked([node(3, "2026-03-03")], { full: true, totalCount: 3 }));
    expect(Object.keys(applied.records)).toEqual(["1", "2", "3"]);
    expect(applied.consistent).toBe(false);
    expect(applied.mark).toBe("2026-03-03");
  });

  it("does not let a duplicate across pages pass as a whole walk", () => {
    const applied = applyWalk(stored, null, walked([node(3, "2026-03-03"), node(3, "2026-03-01")], { full: true, totalCount: 2 }));
    expect(applied.consistent).toBe(false);
    expect(Object.keys(applied.records)).toEqual(["1", "2", "3"]);
  });

  it("is consistent only when the walk finished and the count agrees", () => {
    expect(applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3 })).consistent).toBe(true);
    expect(applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3, complete: false })).consistent).toBe(false);
    expect(applyWalk(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: null })).consistent).toBe(false);
  });
});

describe("storeAfter", () => {
  const now = new Date("2026-04-01T00:00:00Z");
  const before: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-01-01", syncedAt: "2026-01-02T00:00:00.000Z" };
  const applied = <T>(records: Record<string, T>, mark: string | null, consistent: boolean) => ({ records, mark, consistent });

  it("moves the sync time only when both kinds ended consistent", () => {
    const issues = applied({ "1": issue(1) }, "2026-03-02", true);
    expect(storeAfter(before, issues, applied<InsightsPr>({}, null, true), now).syncedAt).toBe("2026-04-01T00:00:00.000Z");
    expect(storeAfter(before, issues, applied<InsightsPr>({}, null, false), now).syncedAt).toBe("2026-01-02T00:00:00.000Z");
  });

  it("carries each kind's records and mark", () => {
    const store = storeAfter(before, applied({ "9": issue(9) }, "2026-03-09", false), applied<InsightsPr>({}, "2026-02-01", true), now);
    expect(store.issues["9"]?.number).toBe(9);
    expect(store.issuesUpdatedThrough).toBe("2026-03-09");
    expect(store.prsUpdatedThrough).toBe("2026-02-01");
  });
});

const depsWith = (over: Partial<InsightsSyncDeps>): { deps: InsightsSyncDeps; written: InsightsStore[] } => {
  const written: InsightsStore[] = [];
  const empty: PageFetcher<never> = async () => ({ ok: true, page: { nodes: [], hasNextPage: false, endCursor: null, totalCount: 0 } });
  const deps: InsightsSyncDeps = {
    fetchIssues: empty,
    fetchPrs: empty,
    read: async () => null,
    commit: async (store) => {
      written.push(store);
      return true;
    },
    now: () => new Date("2026-04-01T00:00:00Z"),
    ...over,
  };
  return { deps, written };
};

describe("syncInsights", () => {
  it("continues from the stored mark and writes the result", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-03-04" };
    const { fetch, asked } = pages([[node(5, "2026-03-05"), node(4, "2026-03-04"), node(3, "2026-03-03")], [node(2, "2026-03-02")]], null, 2);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["4", "5"]);
    expect(written[0]?.issuesUpdatedThrough).toBe("2026-03-05");
  });

  // An issue deleted since the last sync leaves the stored count above GitHub's; the same sync then
  // walks everything, and that whole walk replaces the records.
  it("follows a drifted incremental walk with a full one in the same sync", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2) }, issuesUpdatedThrough: "2026-03-02" };
    const { fetch, asked } = pages([[node(2, "2026-03-02")]], null, 1);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, null]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["2"]);
    expect(written[0]?.syncedAt).toBe("2026-04-01T00:00:00.000Z");
  });

  it("leaves the sync time alone while the counts still disagree", async () => {
    const { fetch, asked } = pages([[node(2, "2026-03-02")]], null, 5);
    const { deps, written } = depsWith({ fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toHaveLength(3);
    expect(written[0]?.syncedAt).toBeNull();
    expect(written[0]?.issues["2"]?.number).toBe(2);
  });

  it("reports a failed walk and still writes what it read", async () => {
    const { fetch } = pages([[node(5, "2026-03-05")], [node(4, "2026-03-04")]], 1);
    const { deps, written } = depsWith({ fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "failed", error: "HTTP 502" });
    expect(written[0]?.issuesUpdatedThrough).toBeNull();
    expect(written[0]?.syncedAt).toBeNull();
  });
});

describe("createInsightsSyncer", () => {
  it("joins a sync already running for the same repo, whatever its spelling", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    const { deps } = depsWith({
      read: async () => {
        reads += 1;
        await gate;
        return null;
      },
    });
    const syncer = createInsightsSyncer(deps);
    const first = syncer.start("O/R");
    const second = syncer.start("o/r");
    expect(syncer.status("o/r")).toEqual({ state: "syncing", error: null });
    release();
    await Promise.all([first, second]);
    expect(reads).toBe(1);
    expect(syncer.status("o/r")).toEqual({ state: "idle", error: null });
  });

  // Two servers sharing one home: the slower one must not put back the file it started from.
  it("does not let a sync that started from an older file overwrite a newer one", async () => {
    const disk: { store: InsightsStore | null } = { store: null };
    const commit = async (store: InsightsStore, base: InsightsStore | null): Promise<boolean> => {
      if (storeRevision(disk.store) !== storeRevision(base)) return false;
      disk.store = store;
      return true;
    };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let fetching: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => (fetching = resolve));
    const slow: PageFetcher<InsightsIssue> = async () => {
      fetching();
      await gate;
      return { ok: false, error: "offline" };
    };
    const first = createInsightsSyncer(depsWith({ read: async () => disk.store, commit, fetchIssues: slow }).deps).start("o/r");
    await reached;
    const second = await createInsightsSyncer(
      depsWith({ read: async () => disk.store, commit, fetchIssues: pages([[node(1, "2026-03-01")]]).fetch }).deps,
    ).start("o/r");
    expect(second.state).toBe("idle");
    const kept = disk.store?.syncedAt;
    release();
    expect((await first).state).toBe("failed");
    expect(kept).not.toBeNull();
    expect(disk.store?.syncedAt).toBe(kept);
  });

  it("turns a throw into a failed status instead of rejecting", async () => {
    const { deps } = depsWith({ commit: async () => Promise.reject(new Error("disk full")) });
    const syncer = createInsightsSyncer(deps);
    const status = await syncer.start("o/r");
    expect(status.state).toBe("failed");
    expect(status.error).toContain("disk full");
    expect(syncer.status("o/r")).toEqual(status);
  });

  it("is idle for a repo never synced", () => expect(createInsightsSyncer(depsWith({}).deps).status("x/y")).toEqual({ state: "idle", error: null }));
});
