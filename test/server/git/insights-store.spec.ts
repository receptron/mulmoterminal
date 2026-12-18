// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { emptyInsightsStore } from "../../../common/repoInsights";
import {
  commitInsightsStore,
  insightsFilePath,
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

  it("tells stores apart by any field, records included", () => {
    const base = withIssue("a");
    expect(storeRevision(base)).toBe(storeRevision(structuredClone(base)));
    expect(storeRevision(base)).not.toBe(storeRevision(null));
    expect(storeRevision(base)).not.toBe(storeRevision(withIssue("b")));
    expect(storeRevision(base)).not.toBe(storeRevision({ ...base, syncedAt: null }));
  });
});
