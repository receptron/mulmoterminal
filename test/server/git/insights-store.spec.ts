// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { emptyInsightsStore, type InsightsStore } from "../../../common/repoInsights";
import {
  commitInsightsStore,
  insightsFilePath,
  listInsightsStores,
  parseStoreFile,
  readInsightsStore,
  storedInsightsRepos,
  storeRevision,
  writeInsightsStore,
} from "../../../server/git/insights-store";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "insights-store-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("insights store", () => {
  it("names the file after the repo, lowercased", () =>
    expect(path.basename(insightsFilePath("Receptron/MulmoTerminal", dir))).toBe("receptron__mulmoterminal.json"));

  it("reads back what it wrote, creating the directory", async () => {
    const nested = path.join(dir, "repo-stats");
    const store = { ...emptyInsightsStore("o/r"), syncedAt: "2026-01-01T00:00:00.000Z" };
    await writeInsightsStore(store, nested);
    expect(await readInsightsStore("O/R", nested)).toEqual(store);
    expect(await storedInsightsRepos(nested)).toEqual(["o/r"]);
  });

  it("reads a missing, broken or foreign file as nothing", async () => {
    expect(await readInsightsStore("o/r", dir)).toBeNull();
    await writeFile(insightsFilePath("a/b", dir), "{not json");
    await writeFile(insightsFilePath("c/d", dir), JSON.stringify({ version: 99, repo: "c/d" }));
    await writeFile(path.join(dir, "notes.txt"), "x");
    expect(await readInsightsStore("a/b", dir)).toBeNull();
    expect(await readInsightsStore("c/d", dir)).toBeNull();
    expect(await storedInsightsRepos(dir)).toEqual([]);
  });

  // A store copied or renamed into the wrong file would otherwise answer for another repo, and the
  // next sync would write that other repo's file from it.
  it("reads a file whose repo is not the one its name says as nothing", async () => {
    await writeFile(insightsFilePath("a/b", dir), JSON.stringify(emptyInsightsStore("c/d")));
    expect(await readInsightsStore("a/b", dir)).toBeNull();
    expect(await storedInsightsRepos(dir)).toEqual([]);
    expect(parseStoreFile(JSON.stringify(emptyInsightsStore("a/b/c")), "a__b.json")).toBeNull();
    expect(parseStoreFile(JSON.stringify(emptyInsightsStore("A/B")), "a__b.json")?.repo).toBe("A/B");
  });

  it("reads a store written in the previous format as nothing, so the next sync rebuilds it", async () => {
    await writeFile(insightsFilePath("a/b", dir), JSON.stringify({ ...emptyInsightsStore("a/b"), version: 1 }));
    expect(await readInsightsStore("a/b", dir)).toBeNull();
  });

  it("refuses a timestamp the walk could not compare", async () => {
    await writeFile(insightsFilePath("a/b", dir), JSON.stringify({ ...emptyInsightsStore("a/b"), issuesUpdatedThrough: "invalid" }));
    expect(await readInsightsStore("a/b", dir)).toBeNull();
  });

  it("hands back the same parsed store until the file changes", async () => {
    await writeInsightsStore(emptyInsightsStore("a/b"), dir);
    const first = await readInsightsStore("a/b", dir);
    expect(await readInsightsStore("a/b", dir)).toBe(first);
    await writeInsightsStore({ ...emptyInsightsStore("a/b"), syncedAt: "2026-05-01T00:00:00.000Z" }, dir);
    expect((await readInsightsStore("a/b", dir))?.syncedAt).toBe("2026-05-01T00:00:00.000Z");
  });

  it("neither reads nor writes a name that is not owner/repo", async () => {
    expect(await readInsightsStore("../../etc", dir)).toBeNull();
    await expect(writeInsightsStore(emptyInsightsStore("a/b/c"), dir)).rejects.toThrow("not a GitHub owner/repo");
  });

  it("lists nothing when the directory does not exist", async () => expect(await storedInsightsRepos(path.join(dir, "absent"))).toEqual([]));

  // A file the reader would refuse must never be written: the sync would report success and the
  // next read would see no store at all.
  it("refuses to write a store its own reader would refuse", async () => {
    const store = { ...emptyInsightsStore("o/r"), syncedAt: "not a date" };
    await expect(writeInsightsStore(store, dir)).rejects.toThrow("does not match its schema");
    expect(await readInsightsStore("o/r", dir)).toBeNull();
  });

  // An inaccessible directory is not an empty one, or a scheduled refresh would report success.
  it("throws rather than listing nothing when the directory cannot be read", async () => {
    const notADirectory = path.join(dir, "file");
    await writeFile(notADirectory, "x");
    await expect(storedInsightsRepos(notADirectory)).rejects.toThrow("cannot list insights stores");
  });

  it("throws rather than reading nothing when the file cannot be read", async () => {
    await mkdir(insightsFilePath("o/r", dir));
    await expect(readInsightsStore("o/r", dir)).rejects.toThrow("cannot read insights store");
  });
});

describe("a store written before deploys were counted", () => {
  // The literal shape #4125 wrote: no `deploys` key at all.
  const legacy = {
    version: 2,
    repo: "o/r",
    syncedAt: "2026-01-01T00:00:00.000Z",
    issuesUpdatedThrough: "2026-01-01T00:00:00Z",
    prsUpdatedThrough: null,
    issues: {
      "1": { number: 1, title: "t", state: "OPEN", createdAt: "2026-01-01T00:00:00Z", closedAt: null, labels: [], mentionsRegression: false, truncated: false },
    },
    pullRequests: {},
  };

  it("still reads, keeps its records and marks, and takes a sync's deploys", async () => {
    await writeFile(insightsFilePath("o/r", dir), JSON.stringify(legacy));
    const base = await readInsightsStore("o/r", dir);
    expect(base).toMatchObject({ deploys: null, issuesUpdatedThrough: "2026-01-01T00:00:00Z", issues: legacy.issues });
    if (base === null) throw new Error("the legacy store did not read");
    const deploys = { source: "tags" as const, name: null, at: ["2026-01-02T00:00:00.000Z"] };
    expect(await commitInsightsStore({ ...base, deploys }, base, dir)).toBe(true);
    expect((await readInsightsStore("o/r", dir))?.deploys).toEqual(deploys);
  });

  it("refuses a file whose run days are not calendar days", async () => {
    const ci = { finalThrough: "2026-13-01", readThrough: null, days: {} };
    await writeFile(insightsFilePath("o/r", dir), JSON.stringify({ ...legacy, deploys: null, ci }));
    expect(await readInsightsStore("o/r", dir)).toBeNull();
    const day = { finalThrough: null, readThrough: null, days: { "2026-02-30": { defaultPush: {}, pullRequest: {}, other: {} } } };
    await writeFile(insightsFilePath("o/r", dir), JSON.stringify({ ...legacy, deploys: null, ci: day }));
    expect(await readInsightsStore("o/r", dir)).toBeNull();
  });

  it("reads with no workflow runs, and takes a sync's", async () => {
    await writeFile(insightsFilePath("o/r", dir), JSON.stringify({ ...legacy, deploys: null }));
    const base = await readInsightsStore("o/r", dir);
    expect(base?.ci).toEqual({ finalThrough: null, readThrough: null, days: {} });
    if (base === null) throw new Error("the legacy store did not read");
    const ci = { finalThrough: null, readThrough: "2026-01-02", days: { "2026-01-02": { defaultPush: { success: 1 }, pullRequest: {}, other: {} } } };
    expect(await commitInsightsStore({ ...base, ci }, base, dir)).toBe(true);
    expect((await readInsightsStore("o/r", dir))?.ci).toEqual(ci);
  });
});

describe("commitInsightsStore", () => {
  const synced = (at: string) => ({ ...emptyInsightsStore("o/r"), syncedAt: at });

  it("writes when the file still holds the store the sync started from", async () => {
    expect(await commitInsightsStore(synced("2026-01-01T00:00:00.000Z"), null, dir)).toBe(true);
    const base = await readInsightsStore("o/r", dir);
    expect(await commitInsightsStore(synced("2026-02-01T00:00:00.000Z"), base, dir)).toBe(true);
    expect((await readInsightsStore("o/r", dir))?.syncedAt).toBe("2026-02-01T00:00:00.000Z");
  });

  // Another MulmoTerminal on the same home synced meanwhile; its newer file stands.
  it("writes nothing when another writer moved the file since the sync read it", async () => {
    await writeInsightsStore(synced("2026-03-01T00:00:00.000Z"), dir);
    const before = await readFile(insightsFilePath("o/r", dir), "utf8");
    expect(await commitInsightsStore(synced("2026-02-01T00:00:00.000Z"), null, dir)).toBe(false);
    expect(await readFile(insightsFilePath("o/r", dir), "utf8")).toBe(before);
  });

  const withIssue = (title: string) => ({
    ...synced("2026-01-01T00:00:00.000Z"),
    issues: {
      "1": { number: 1, title, state: "OPEN", createdAt: "2026-01-01T00:00:00Z", closedAt: null, labels: [], mentionsRegression: false, truncated: false },
    },
  });

  // A failed walk can change one record and nothing else: the sync time, marks and counts all stay.
  it("refuses a commit when only a record changed under it", async () => {
    await writeInsightsStore(withIssue("old"), dir);
    const base = await readInsightsStore("o/r", dir);
    await writeInsightsStore(withIssue("changed by another writer"), dir);
    expect(await commitInsightsStore(withIssue("mine"), base, dir)).toBe(false);
    expect((await readInsightsStore("o/r", dir))?.issues["1"]?.title).toBe("changed by another writer");
  });

  it("refuses a commit when only the workflow runs changed under it", async () => {
    const counted = (failures: number): InsightsStore => ({
      ...withIssue("same"),
      ci: { finalThrough: null, readThrough: "2026-01-02", days: { "2026-01-02": { defaultPush: { failure: failures }, pullRequest: {}, other: {} } } },
    });
    await writeInsightsStore(counted(1), dir);
    const base = await readInsightsStore("o/r", dir);
    await writeInsightsStore(counted(2), dir);
    expect(await commitInsightsStore(counted(3), base, dir)).toBe(false);
    expect((await readInsightsStore("o/r", dir))?.ci.days["2026-01-02"]?.defaultPush).toEqual({ failure: 2 });
  });

  it("tells stores apart by any field, records included", () => {
    const base = withIssue("a");
    expect(storeRevision(base)).toBe(storeRevision(structuredClone(base)));
    expect(storeRevision(base)).not.toBe(storeRevision(null));
    expect(storeRevision(base)).not.toBe(storeRevision(withIssue("b")));
    expect(storeRevision(base)).not.toBe(storeRevision({ ...base, syncedAt: null }));
  });
});

// A directory in place of one store's file: that file names no repo, the others still list.
describe("listInsightsStores", () => {
  it("lists the readable stores and reports the unreadable one apart", async () => {
    await writeInsightsStore(emptyInsightsStore("o/good"), dir);
    await mkdir(path.join(dir, "o__bad.json"));
    const listed = await listInsightsStores(dir);
    expect(listed.repos).toEqual(["o/good"]);
    expect(listed.unreadable).toHaveLength(1);
    expect(listed.unreadable[0]).toContain("o__bad.json");
    expect(await storedInsightsRepos(dir)).toEqual(["o/good"]);
  });
});

// A record-only change of the same length inside one mtime tick looks unchanged to the cache; the
// check a commit rests on must read the file itself.
describe("commitInsightsStore over a replacement the cache cannot see", () => {
  it("refuses when the file changed at the same size and mtime", async () => {
    const titled = (title: string) => ({
      ...emptyInsightsStore("o/r"),
      issues: {
        "1": { number: 1, title, state: "OPEN", createdAt: "2026-01-01T00:00:00Z", closedAt: null, labels: [], mentionsRegression: false, truncated: false },
      },
    });
    // One fixed whole second on both writes, set before the first read: every filesystem stores it exactly.
    const second = 1_767_225_600;
    await writeInsightsStore(titled("aaaa"), dir);
    const file = insightsFilePath("o/r", dir);
    await utimes(file, second, second);
    const base = await readInsightsStore("o/r", dir);
    await writeInsightsStore(titled("bbbb"), dir);
    await utimes(file, second, second);
    expect(await readInsightsStore("o/r", dir)).toBe(base);
    expect(await commitInsightsStore(titled("mine"), base, dir)).toBe(false);
    expect(JSON.parse(await readFile(file, "utf8")).issues["1"].title).toBe("bbbb");
  });
});
