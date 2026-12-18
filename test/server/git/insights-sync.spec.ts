// @vitest-environment node
import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsIssue, type InsightsPr, type InsightsStore } from "../../../common/repoInsights";
import {
  coverage,
  storeAfter,
  createInsightsSyncer,
  syncInsights,
  walkUpdatedSince,
  type InsightsSyncDeps,
  type PageFetcher,
  type WalkResult,
} from "../../../server/git/insights-sync";
import type { InsightsNode } from "../../../server/git/insights-parse";
import type { DeploysResult } from "../../../server/git/insights-deploys";
import type { CiResult } from "../../../server/git/insights-ci";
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
    expect(walk.reachedEnd).toBe(true);
    expect(walk.totalCount).toBe(5);
    expect(asked).toEqual([null, "c1", "c2"]);
  });

  it("stops at the first node older than the mark, keeping the ones that equal it", async () => {
    const { fetch, asked } = pages(served);
    const walk = await walkUpdatedSince(fetch, "o/r", "2026-03-03");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4, 3]);
    expect(walk.complete).toBe(true);
    expect(walk.reachedEnd).toBe(false);
    expect(asked).toEqual([null, "c1"]);
  });

  it("compares times as instants, whatever their precision", async () => {
    const { fetch } = pages([[node(2, "2026-03-03T00:00:00.500Z"), node(1, "2026-03-02T23:59:59Z")]]);
    const walk = await walkUpdatedSince(fetch, "o/r", "2026-03-03T00:00:00Z");
    expect(walk.nodes.map((n) => n.record.number)).toEqual([2]);
    expect(walk.seen.map((n) => n.record.number)).toEqual([2, 1]);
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

  it("stops, incomplete, on a reused cursor even on a last page or one that crosses the mark", async () => {
    const reusing =
      (second: InsightsNode<InsightsIssue>[], hasNextPage: boolean): PageFetcher<InsightsIssue> =>
      async (_repo, after) => ({
        ok: true,
        page:
          after === null
            ? { nodes: [node(3, "2026-03-03")], hasNextPage: true, endCursor: "a", totalCount: 3 }
            : { nodes: second, hasNextPage, endCursor: "a", totalCount: 3 },
      });
    expect((await walkUpdatedSince(reusing([node(2, "2026-03-02")], false), "o/r", null)).complete).toBe(false);
    expect((await walkUpdatedSince(reusing([node(2, "2026-03-02"), node(1, "2026-03-01")], true), "o/r", "2026-03-02")).complete).toBe(false);
  });

  it("keeps what it read and reports incomplete when a page fails", async () => {
    const { fetch } = pages(served, 1);
    const walk = await walkUpdatedSince(fetch, "o/r", null);
    expect(walk.nodes.map((n) => n.record.number)).toEqual([5, 4]);
    expect(walk.reachedEnd).toBe(false);
    expect(walk.complete).toBe(false);
    expect(walk.error).toBe("HTTP 502");
  });
});

const walked = <T>(nodes: InsightsNode<T>[], over: Partial<WalkResult<T>> = {}): WalkResult<T> => ({
  nodes,
  seen: nodes,
  complete: true,
  reachedEnd: true,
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
    const covered = coverage(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 3, reachedEnd: false }));
    expect(Object.keys(covered?.records ?? {})).toEqual(["1", "2", "3"]);
    expect(covered?.mark).toBe("2026-03-03");
  });

  it("covers nothing when the walk stopped at the mark but the count moved (an issue left)", () =>
    expect(coverage(stored, "2026-03-01", walked([node(3, "2026-03-03")], { totalCount: 2, reachedEnd: false }))).toBeNull());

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
});

const CI_DAY = { defaultPush: { success: 2 }, pullRequest: { failure: 1 }, other: {} };
const CI_READ: CiResult = { ci: { finalThrough: "2026-03-20", readThrough: "2026-03-31", days: { "2026-03-30": CI_DAY } }, error: null };

describe("storeAfter", () => {
  const now = new Date("2026-04-01T00:00:00Z");
  const before: InsightsStore = { ...emptyInsightsStore("o/r"), issuesUpdatedThrough: "2026-01-01", syncedAt: "2026-01-02T00:00:00.000Z" };
  const outcome = <T>(records: Record<string, T>, mark: string | null, error: string | null) => ({ records, mark, error });
  const read: DeploysResult = { ok: true, deploys: { source: "tags", name: null, at: ["2026-03-01T00:00:00Z"] } };
  const unread: DeploysResult = { ok: false, error: "registry down" };

  it("moves the sync time only when neither kind nor the deploys failed", () => {
    const issues = outcome({ "1": issue(1) }, "2026-03-02", null);
    expect(storeAfter(before, issues, outcome<InsightsPr>({}, null, null), read, CI_READ, now).syncedAt).toBe("2026-04-01T00:00:00.000Z");
    expect(storeAfter(before, issues, outcome<InsightsPr>({}, null, "x"), read, CI_READ, now).syncedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(storeAfter(before, issues, outcome<InsightsPr>({}, null, null), unread, CI_READ, now).syncedAt).toBe("2026-01-02T00:00:00.000Z");
  });

  it("replaces the deploys when they were read and keeps the old ones when not", () => {
    const kept = { ...before, deploys: { source: "npm" as const, name: "p", at: [] } };
    const none = outcome<InsightsIssue>({}, null, null);
    expect(storeAfter(kept, none, outcome<InsightsPr>({}, null, null), read, CI_READ, now).deploys).toEqual(read.ok ? read.deploys : null);
    expect(storeAfter(kept, none, outcome<InsightsPr>({}, null, null), unread, CI_READ, now).deploys).toEqual(kept.deploys);
  });

  it("keeps a deploy dated after now out until a sync after that date", () => {
    const ahead: DeploysResult = { ok: true, deploys: { source: "tags", name: null, at: ["2026-03-01T00:00:00Z", "2026-04-01T00:00:01Z"] } };
    const none = outcome<InsightsIssue>({}, null, null);
    expect(storeAfter(before, none, outcome<InsightsPr>({}, null, null), ahead, CI_READ, now).deploys?.at).toEqual(["2026-03-01T00:00:00Z"]);
    const later = new Date("2026-04-01T00:00:01Z");
    expect(storeAfter(before, none, outcome<InsightsPr>({}, null, null), ahead, CI_READ, later).deploys?.at).toHaveLength(2);
  });

  it("takes the runs as read, and does not move the sync time when they failed part way", () => {
    const none = outcome<InsightsIssue>({}, null, null);
    expect(storeAfter(before, none, outcome<InsightsPr>({}, null, null), read, CI_READ, now).ci).toEqual(CI_READ.ci);
    const partial: CiResult = { ...CI_READ, error: "connection reset" };
    const store = storeAfter(before, none, outcome<InsightsPr>({}, null, null), read, partial, now);
    expect(store.ci).toEqual(CI_READ.ci);
    expect(store.syncedAt).toBe(before.syncedAt);
  });

  it("carries each kind's records and mark", () => {
    const store = storeAfter(before, outcome({ "9": issue(9) }, "2026-03-09", "x"), outcome<InsightsPr>({}, "2026-02-01", null), read, CI_READ, now);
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
    fetchDeploys: async () => ({ ok: true, deploys: { source: "none", name: null, at: [] } }),
    fetchCi: async (_repo, ci) => ({ ci, error: null }),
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
  it("writes what it read and fails when the deploys could not be read, keeping the old ones", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), deploys: { source: "npm", name: "pkg", at: ["2026-01-01T00:00:00Z"] } };
    const { fetch } = pages([[node(1, "2026-03-01")]], null, 1);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch, fetchDeploys: async () => ({ ok: false, error: "registry down" }) });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "failed", error: "registry down" });
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1"]);
    expect(written[0]?.deploys).toEqual(stored.deploys);
    expect(written[0]?.syncedAt).toBeNull();
  });

  it("continues from the stored mark and writes the result", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "2": issue(2), "3": issue(3), "4": issue(4) }, issuesUpdatedThrough: "2026-03-04" };
    const { fetch, asked } = pages([[node(5, "2026-03-05"), node(4, "2026-03-04"), node(3, "2026-03-03")], [node(2, "2026-03-02")]], null, 4);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["2", "3", "4", "5"]);
    expect(written[0]?.issuesUpdatedThrough).toBe("2026-03-05");
  });

  // An issue deleted since the last sync leaves the stored count above GitHub's; the same sync then
  // reads everything, and that whole read replaces the records.
  it("follows a walk from the mark that no longer adds up with a full read", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2), "3": issue(3) }, issuesUpdatedThrough: "2026-03-02" };
    const { fetch, asked } = pages([[node(3, "2026-03-03"), node(1, "2026-03-01")], [node(1, "2026-03-01")]], null, 2);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, null, "c1"]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1", "3"]);
    expect(written[0]?.syncedAt).toBe("2026-04-01T00:00:00.000Z");
  });

  it("walks pull requests from their own mark, not the issues'", async () => {
    const prNode = (number: number, updatedAt: string): InsightsNode<InsightsPr> => ({
      record: {
        number,
        title: "p",
        state: "OPEN",
        createdAt: "2026-01-01T00:00:00Z",
        mergedAt: null,
        closedAt: null,
        labels: [],
        comments: 0,
        reviewThreads: 0,
        changesRequested: 0,
        closingIssues: [],
        mentionsRegression: false,
        truncated: false,
      },
      updatedAt,
    });
    const stored: InsightsStore = {
      ...emptyInsightsStore("o/r"),
      pullRequests: { "1": prNode(1, "x").record },
      prsUpdatedThrough: "2026-03-02",
      issuesUpdatedThrough: null,
    };
    const { fetch, asked } = pages([[prNode(2, "2026-03-03"), prNode(1, "2026-03-01")], [prNode(0, "2026-02-01")]], null, 2);
    const { deps, written } = depsWith({ read: async () => stored, fetchPrs: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null]);
    expect(written[0]?.prsUpdatedThrough).toBe("2026-03-03");
  });

  // Reproduction from review round 5: a walk stopped at the mark read #4, which the store does not
  // hold, while #2 that it does hold has left. The sizes agree; the membership does not.
  it("reads everything when a walk from the mark meets a node the store does not hold", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2), "3": issue(3) }, issuesUpdatedThrough: "2026-01-04" };
    const { fetch, asked } = pages([[titled(1, "one", "2026-01-05"), titled(4, "four", "2026-01-03")], [titled(3, "three", "2026-01-01")]], null, 3);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, null, "c1"]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1", "3", "4"]);
  });

  // Reproduction from review round 6: the connection grew by #4, which the walk read as an OLDER
  // node. Stored plus fresh numbers three against GitHub's four; reading #4 must not make up the count.
  it("reads everything when a walk from the mark reads an unknown older node that accounts for growth", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2), "3": issue(3) }, issuesUpdatedThrough: "2026-01-04" };
    const { fetch, asked } = pages(
      [[titled(1, "one", "2026-01-05"), titled(4, "four", "2026-01-03"), titled(2, "two", "2026-01-02")], [titled(3, "three", "2026-01-01")]],
      null,
      4,
    );
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null, null, "c1"]);
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1", "2", "3", "4"]);
    expect(written[0]?.issues["4"]?.title).toBe("four");
  });

  // A last page that holds nodes older than the mark is judged by all of them, and they replace the records.
  it("takes a whole read from the mark, older nodes included, when it adds up", async () => {
    const stored: InsightsStore = { ...emptyInsightsStore("o/r"), issues: { "1": issue(1), "2": issue(2) }, issuesUpdatedThrough: "2026-01-02" };
    const { fetch, asked } = pages([[titled(1, "one now", "2026-01-05"), titled(2, "two", "2026-01-01")]], null, 2);
    const { deps, written } = depsWith({ read: async () => stored, fetchIssues: fetch });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual([null]);
    expect(written[0]?.issues["1"]?.title).toBe("one now");
    expect(Object.keys(written[0]?.issues ?? {})).toEqual(["1", "2"]);
    expect(written[0]?.issuesUpdatedThrough).toBe("2026-01-05");
  });

  // A short full read is not patched up from a second walk: it fails, and the next sync reads
  // everything again, whose whole set replaces the records — what left is gone.
  it("fails a short full read, and lets the next full read replace the records", async () => {
    const first = depsWith({ fetchIssues: walks([{ pages: [[titled(1, "one", "2026-01-04"), titled(2, "two", "2026-01-02")]], totalCount: 3 }]).fetch });
    expect((await syncInsights("o/r", first.deps)).state).toBe("failed");
    expect(first.written[0]?.issuesUpdatedThrough).toBeNull();
    const second = depsWith({
      read: async () => first.written[0] ?? null,
      fetchIssues: walks([{ pages: [[titled(1, "one", "2026-01-04"), titled(3, "three", "2026-01-03")]], totalCount: 2 }]).fetch,
    });
    expect(await syncInsights("o/r", second.deps)).toEqual({ state: "idle", error: null });
    expect(Object.keys(second.written[0]?.issues ?? {})).toEqual(["1", "3"]);
  });

  // Reproduction from review round 4: a walk from the mark whose LAST page holds an older node read
  // the whole connection, so it is judged by everything it read and stored records cannot make up
  // the count; the update the short read missed is picked up by the next sync.
  it("judges a walk that reached the end by everything it read, even past the mark", async () => {
    const initial = depsWith({
      fetchIssues: walks([{ pages: [[titled(1, "day2", "2026-01-02"), titled(2, "day1", "2026-01-01"), titled(3, "day1", "2026-01-01")]], totalCount: 3 }])
        .fetch,
    });
    expect((await syncInsights("o/r", initial.deps)).state).toBe("idle");
    expect(initial.written[0]?.issuesUpdatedThrough).toBe("2026-01-02");
    const shortRead = walks([{ pages: [[titled(1, "day4", "2026-01-04"), titled(3, "day1", "2026-01-01")]], totalCount: 3 }]);
    const short = depsWith({ read: async () => initial.written[0] ?? null, fetchIssues: shortRead.fetch });
    expect((await syncInsights("o/r", short.deps)).state).toBe("failed");
    // It already read everything, so reading it all again in the same sync would add nothing.
    expect(shortRead.asked).toEqual([null]);
    expect(short.written[0]?.issuesUpdatedThrough).toBeNull();
    const healthy = depsWith({
      read: async () => short.written[0] ?? null,
      fetchIssues: walks([{ pages: [[titled(1, "day4", "2026-01-04"), titled(2, "day3", "2026-01-03"), titled(3, "day1", "2026-01-01")]], totalCount: 3 }])
        .fetch,
    });
    expect(await syncInsights("o/r", healthy.deps)).toEqual({ state: "idle", error: null });
    expect(healthy.written[0]?.issues["2"]?.title).toBe("day3");
    expect(healthy.written[0]?.issuesUpdatedThrough).toBe("2026-01-04");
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
  it("reports a CI read that stopped short, keeping what it read", async () => {
    const { deps, written } = depsWith({
      fetchCi: async (_repo, ci) => ({ ci: { ...ci, readThrough: "2026-03-05" }, error: "the workflow runs of o/r on 2026-03-06: down" }),
    });
    const status = await syncInsights("o/r", deps);
    expect(status.state).toBe("failed");
    expect(status.error).toContain("2026-03-06: down");
    expect(written.at(-1)?.ci.readThrough).toBe("2026-03-05");
  });

  it("reads the runs again from the newer file's record when a commit is refused", async () => {
    const older = { ...emptyInsightsStore("o/r"), ci: { ...CI_READ.ci, finalThrough: "2026-03-01" } };
    const newer = { ...emptyInsightsStore("o/r"), ci: { ...CI_READ.ci, finalThrough: "2026-03-10" } };
    const files = [older, newer];
    const asked: (string | null)[] = [];
    const refusals = [false, true];
    const { deps, written } = depsWith({
      read: async () => files.shift() ?? newer,
      commit: async (store) => {
        written.push(store);
        return refusals.shift() ?? true;
      },
      fetchCi: async (_repo, ci) => {
        asked.push(ci.finalThrough);
        return { ci: { ...ci, readThrough: "2026-03-31" }, error: null };
      },
    });
    expect(await syncInsights("o/r", deps)).toEqual({ state: "idle", error: null });
    expect(asked).toEqual(["2026-03-01", "2026-03-10"]);
    expect(written.at(-1)?.ci.finalThrough).toBe("2026-03-10");
  });

  it("redoes a refused commit once from the newer file, then reports one that keeps being refused", async () => {
    const refusals = [false, true];
    const once = depsWith({ commit: async () => refusals.shift() ?? true });
    expect(await syncInsights("o/r", once.deps)).toEqual({ state: "idle", error: null });
    let reads = 0;
    let commits = 0;
    const never = depsWith({
      read: async () => {
        reads += 1;
        return null;
      },
      commit: async () => {
        commits += 1;
        return false;
      },
    });
    expect((await syncInsights("o/r", never.deps)).error).toContain("kept writing");
    expect([reads, commits]).toEqual([2, 2]);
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
