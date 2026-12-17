// @vitest-environment node
import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsIssue, type InsightsPr, type InsightsStore } from "../../../common/repoInsights";
import {
  applyWalk,
  applyWalks,
  createInsightsSyncer,
  syncInsights,
  walkUpdatedSince,
  type InsightsSyncDeps,
  type PageFetcher,
  type WalkResult,
} from "../../../server/git/insights-sync";
import type { InsightsNode } from "../../../server/git/insights-parse";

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
    expect(applyWalk(stored, "2026-03-01", walked([], { totalCount: null })).mark).toBe("2026-03-01");
  });

  // Newest first, so the first copy of an item that moved while the pages were read is the newer one.
  it("keeps the first copy of an item that appears twice", () => {
    const newer = { record: { ...issue(4), state: "CLOSED" }, updatedAt: "2026-03-05" };
    const applied = applyWalk({}, null, walked([newer, node(4, "2026-03-01")], { full: true }));
    expect(applied.records["4"]?.state).toBe("CLOSED");
  });
});

describe("applyWalks", () => {
  const now = new Date("2026-04-01T00:00:00Z");
  const noPrs = walked<InsightsPr>([]);

  it("moves each mark to the newest update a complete walk saw", () => {
    const store = applyWalks(emptyInsightsStore("o/r"), walked([node(2, "2026-03-02"), node(1, "2026-03-01")]), noPrs, now);
    expect(store.issuesUpdatedThrough).toBe("2026-03-02");
    expect(store.prsUpdatedThrough).toBeNull();
    expect(store.syncedAt).toBe("2026-04-01T00:00:00.000Z");
    expect(Object.keys(store.issues)).toEqual(["1", "2"]);
  });

  it("keeps the mark and the sync time when a walk did not finish, but keeps the records", () => {
    const before: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-01-01", syncedAt: "2026-01-02T00:00:00.000Z" };
    const store = applyWalks(before, walked([node(9, "2026-03-09")], { complete: false, error: "x" }), noPrs, now);
    expect(store.issuesUpdatedThrough).toBe("2026-01-01");
    expect(store.syncedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(store.issues["9"]?.number).toBe(9);
  });

  it("replaces a record that was updated", () => {
    const before: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1) } };
    const updated = { record: { ...issue(1), closedAt: "2026-03-01T00:00:00Z" }, updatedAt: "2026-03-01" };
    expect(applyWalks(before, walked([updated]), noPrs, now).issues["1"]?.closedAt).toBe("2026-03-01T00:00:00Z");
  });
});

const depsWith = (over: Partial<InsightsSyncDeps>): { deps: InsightsSyncDeps; written: InsightsStore[] } => {
  const written: InsightsStore[] = [];
  const empty: PageFetcher<never> = async () => ({ ok: true, page: { nodes: [], hasNextPage: false, endCursor: null, totalCount: 0 } });
  const deps: InsightsSyncDeps = {
    fetchIssues: empty,
    fetchPrs: empty,
    read: async () => null,
    write: async (store) => void written.push(store),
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

  it("turns a throw into a failed status instead of rejecting", async () => {
    const { deps } = depsWith({ write: async () => Promise.reject(new Error("disk full")) });
    const syncer = createInsightsSyncer(deps);
    const status = await syncer.start("o/r");
    expect(status.state).toBe("failed");
    expect(status.error).toContain("disk full");
    expect(syncer.status("o/r")).toEqual(status);
  });

  it("is idle for a repo never synced", () => expect(createInsightsSyncer(depsWith({}).deps).status("x/y")).toEqual({ state: "idle", error: null }));
});
