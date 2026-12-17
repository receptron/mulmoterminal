// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { emptyInsightsStore } from "../../../common/repoInsights";
import { insightsFilePath, readInsightsStore, storedInsightsRepos, writeInsightsStore } from "../../../server/git/insights-store";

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

  it("lists nothing when the directory does not exist", async () => expect(await storedInsightsRepos(path.join(dir, "absent"))).toEqual([]));
});
