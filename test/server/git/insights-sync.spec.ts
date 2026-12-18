// @vitest-environment node
import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsIssue, type InsightsPr, type InsightsStore } from "../../../common/repoInsights";
import {
  coverage,
  joinCatchUp,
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
    expect(walk.reachedMark).toBe(false);
    expect(walk.totalCount).toBe(5);
    expect(asked).toEqual([null, "c1", "c2"]);
  });

  it("stops at the first node older than the mark, keeping the ones that equal it", async () => {
    const { fetch, asked } = pages(served);
    const walk = await walkUpdatedSince(fetch, "o/r", "2026-03-03");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4, 3]);
    expect(walk.complete).toBe(true);
    expect(walk.reachedMark).toBe(true);
    expect(asked).toEqual([null, "c1"]);
  });

  it("compares times as instants, whatever their precision", async () => {
    const { fetch } = pages([[node(2, "2026-03-03T00:00:00.500Z"), node(1, "2026-03-02T23:59:59Z")]]);
    const walk = await walkUpdatedSince(fetch, "o/r", "2026-03-03T00:00:00Z");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([2]);
    expect(walk.reachedMark).toBe(true);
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
    expect(walk.reachedMark).toBe(false);
    expect(walk.complete).toBe(false);
    expect(walk.error).toBe("HTTP 502");
  });
});

const walked = <T>(nodes: InsightsNode<T>[], over: Partial<WalkResult<T>> = {}): WalkResult<T> => ({
  nodes,
  complete: true,
  reachedMark: false,
  totalCount: null,
  error: null,
  ...over,
});

describe("coverage", () => {
  const stored = { "1": issue(1), "2": issue(2), "3": issue(3) };

  // A walk to the end that counts what GitHub counts is the whole connection: that is how a
  // deleted issue leaves the store.
  it("takes a whole walk to the end as the records, using nothing stored", () => {
    const covered = coverage(stored, null, walked([node(3, "2026-03-03"), node(1, "2026-03-01")], { totalCount: 2 }));
    expect(Object.keys(covered?.records ?? {})).toEqual(["1", "3"]);
    expect(covered?.mark).toBe("2026-03-03");
  });

  // Stored history may make up the count only past a mark a covering walk set; at the end of the
  // connection it would hide a node the walk never read.
  it("does not let stored records make up a walk to the end that counts short", () => {
    expect(coverage(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3 }))).toBeNull();
  });

  it("adds a walk that stopped at the mark to the stored records, and moves the mark", () => {
    const covered = coverage(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3, reachedMark: true }));
    expect(Object.keys(covered?.records ?? {})).toEqual(["1", "2", "3"]);
    expect(covered?.mark).toBe("2026-03-03");
  });

  it("covers nothing when the walk stopped at the mark but the count moved (an issue left)", () =>
    expect(coverage(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 2, reachedMark: true }))).toBeNull());

  it("covers nothing for a walk that did not finish, or that has no count", () => {
    expect(coverage(stored, null, walked([node(1, "2026-03-01")], { totalCount: 1, complete: false }))).toBeNull();
    expect(coverage(stored, null, walked([node(1, "2026-03-01")], { totalCount: null }))).toBeNull();
  });

  it("does not let a duplicate across pages pass as a whole walk", () =>
    expect(coverage({}, null, walked([node(3, "2026-03-03"), node(3, "2026-03-01")], { totalCount: 2 }))).toBeNull());

  // Newest first, so the first copy of an item that moved while the pages were read is the newer one.
  it("keeps the first copy of an item that appears twice", () => {
    const newer = { record: { ...issue(4), state: "CLOSED" }, updatedAt: "2026-03-05" };
    expect(coverage({}, null, walked([newer, node(4, "2026-03-01")], { totalCount: 1 }))?.records["4"]?.state).toBe("CLOSED");
  });

  it("judges a full walk and its catch-up as one, the catch-up's copies winning", () => {
    const moved = { record: { ...issue(1), state: "CLOSED" }, updatedAt: "2026-03-09" };
    const joined = joinCatchUp(
      walked([node(2, "2026-03-02"), node(1, "2026-03-01")], { totalCount: 2 }),
      walked([moved], { totalCount: 2, reachedMark: true }),
    );
    const covered = coverage({}, null, joined);
    expect(covered?.records["1"]?.state).toBe("CLOSED");
    expect(covered?.mark).toBe("2026-03-09");
  });
});

describe("storeAfter", () => {
  const now = new Date("2026-04-01T00:00:00Z");
  const before: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-01-01", syncedAt: "2026-01-02T00:00:00.000Z" };
  const outcome = <T>(records: Record<string, T>, mark: string | null, error: string | null) => ({ records, mark, error });

  it("moves the sync time only when neither kind failed", () => {
    const issues = outcome({ "1": issue(1) }, "2026-03-02", null);
    expect(storeAfter(before, issues, outcome<InsightsPr>({}, null, null), now).syncedAt).toBe("2026-04-01T00:00:00.000Z");
    expect(storeAfter(before, issues, outcome<InsightsPr>({}, null, "x"), now).syncedAt).toBe("2026-01-02T00:00:00.000Z");
  });

  it("carries each kind's records and mark", () => {
    const store = storeAfter(before, outcome({ "9": issue(9) }, "2026-03-09", "x"), outcome<InsightsPr>({}, "2026-02-01", null), now);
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

/** A fetcher that answers a scripted list of walks in order: walk i is served `walks[i]`'s pages. */
function walks<T>(script: { pages: InsightsNode<T>[][]; totalCount: number }[]): { fetch: PageFetcher<T>; asked: (string | null)[] } {
  const asked: (string | null)[] = [];
  let walk = -1;
  const fetch: PageFetcher<T> = async (_repo, after) => {
    asked.push(after);
    if (after === null) walk += 1;
    const current = script[Math.min(walk, script.length - 1)];
    const index = after === null ? 0 : Number(after.slice(1));
    const served = current?.pages ?? [];
    const hasNextPage = index < served.length - 1;
    return {
      ok: true,
      page: { nodes: served[index] ?? [], hasNextPage, endCursor: hasNextPage ? `c${String(index + 1)}` : null, totalCount: current?.totalCount ?? 0 },
    };
  };
  return { fetch, asked };
}

const titled = (number: number, title: string, updatedAt: string): InsightsNode<InsightsIssue> => ({ record: { ...issue(number), title }, updatedAt });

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
  // reads everything, and that whole read replaces the records.
  it("follows a walk from the mark that no longer adds up with a full read", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2), "3": issue(3) }, issuesUpdatedThrough: "2026-03-02" };
    const { fetch, asked } = pages([[node(3, "2026-03-03"), node(1, "2026-03-01")]], null, 2);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, null]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1", "3"]);
    expect(written[0]?.syncedAt).toBe("2026-04-01T00:00:00.000Z");
  });

  // An issue updated while the full read ran moves ahead of it and is missed; the walk back to
  // the read's first node picks it up, and the two together add up.
  it("recovers an issue that moved past a full read with the walk back to its first node", async () => {
    const before = [[titled(2, "two", "2026-03-02")], [titled(1, "one", "2026-03-01")]];
    const { fetch, asked } = walks([
      { pages: [[titled(3, "three", "2026-03-03")], [titled(2, "two", "2026-03-02")]], totalCount: 3 },
      { pages: [[titled(1, "one moved", "2026-03-05"), titled(3, "three", "2026-03-03"), ...(before[0] ?? [])]], totalCount: 3 },
    ]);
    const { deps, written } = depsWith({ fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, "c1", null]);
    expect(written[0]?.issues["1"]?.title).toBe("one moved");
    expect(written[0]?.issuesUpdatedThrough).toBe("2026-03-05");
  });

  // The reproduction from review: a short full read must not set a mark that a later healthy walk
  // stops at, or the issue it missed is never read again.
  it("does not let a short full read set a mark that hides the issue it missed", async () => {
    const stale: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "3": { ...issue(3), title: "day1" } } };
    const short = { pages: [[titled(1, "one", "2026-01-04"), titled(2, "two", "2026-01-04")]], totalCount: 3 };
    const healthy = { pages: [[titled(1, "one", "2026-01-04"), titled(2, "two", "2026-01-04")], [titled(3, "day3", "2026-01-03")]], totalCount: 3 };
    const first = depsWith({ read: async () => stale, fetchIssues: walks([short, short]).fetch });
    expect((await syncInsights("o/r", first.deps)).state).toBe("failed");
    const afterShort = first.written[0];
    expect(afterShort?.issuesUpdatedThrough).toBeNull();
    expect(afterShort?.syncedAt).toBeNull();
    const second = depsWith({ read: async () => afterShort ?? null, fetchIssues: walks([healthy]).fetch });
    expect(await syncInsights("o/r", second.deps)).toEqual({ state: "idle", error: null });
    expect(second.written[0]?.issues["3"]?.title).toBe("day3");
  });

  it("reports a read that never adds up as a failure, keeping what it read and the old sync time", async () => {
    const { fetch } = pages([[node(2, "2026-03-02")]], null, 5);
    const { deps, written } = depsWith({ fetchIssues: fetch });
    const status = await syncInsights("o/r", deps);
    expect(status.state).toBe("failed");
    expect(status.error).toContain("issues of o/r read as 1 against GitHub's 5");
    expect(written[0]?.syncedAt).toBeNull();
    expect(written[0]?.issues["2"]?.number).toBe(2);
    expect(written[0]?.issuesUpdatedThrough).toBeNull();
  });

  it("keeps the mark it started from when a walk fails part way", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-03-01" };
    const { fetch } = pages([[node(5, "2026-03-05")], [node(4, "2026-03-04")]], 1);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "failed", error: "HTTP 502" });
    expect(written[0]?.issuesUpdatedThrough).toBe("2026-03-01");
    expect(written[0]?.issues["5"]?.number).toBe(5);
  });

  it("reports a failed walk and still writes what it read", async () => {
    const { fetch } = pages([[node(5, "2026-03-05")], [node(4, "2026-03-04")]], 1);
    const { deps, written } = depsWith({ fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "failed", error: "HTTP 502" });
    expect(written[0]?.issuesUpdatedThrough).toBeNull();
    expect(written[0]?.syncedAt).toBeNull();
  });

  // Another MulmoTerminal wrote meanwhile: the sync is redone once from what it wrote, and only a
  // second refusal is reported.
  it("redoes a refused commit once from the newer file, then reports one that keeps being refused", async () => {
    const refusals = [false, true];
    const once = depsWith({ commit: async () => refusals.shift() ?? true });
    expect(await syncInsights("o/r", once.deps)).toEqual({ state: "idle", error: null });
    const never = depsWith({ commit: async () => false });
    expect((await syncInsights("o/r", never.deps)).error).toContain("kept writing");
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
