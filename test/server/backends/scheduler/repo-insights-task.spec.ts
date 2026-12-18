// @vitest-environment node
// The scheduled refresh returns at once — the tick loop waits on `run` — so a failure has to be
// filed when the work ends, or Automations shows a failing refresh as a success.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const recordExternalRun = vi.hoisted(() => vi.fn<(run: { id: string; errorMessage: string | null }) => Promise<void>>(async () => undefined));
vi.mock("@mulmoclaude/core/scheduler", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mulmoclaude/core/scheduler")>()),
  recordExternalRun,
}));

const { repoInsightsSystemTask } = await import("../../../../server/backends/scheduler/repo-insights-task.js");
const { REPO_INSIGHTS_TASK_ID } = await import("../../../../common/schedulerTasks.js");
const { refreshStoredInsights, syncEach } = await import("../../../../server/git/insights-service.js");

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => recordExternalRun.mockClear());

describe("repoInsightsSystemTask", () => {
  it("returns before the refresh ends", async () => {
    const pending: { resolve?: (value: string | null) => void } = {};
    const refresh = vi.fn(() => new Promise<string | null>((resolve) => (pending.resolve = resolve)));
    await repoInsightsSystemTask(refresh).run();
    expect(refresh).toHaveBeenCalledTimes(1);
    pending.resolve?.(null);
    await settled();
    expect(recordExternalRun).not.toHaveBeenCalled();
  });

  it("files a failure against the task when the refresh reports one", async () => {
    await repoInsightsSystemTask(async () => "o/r: HTTP 502").run();
    await settled();
    expect(recordExternalRun).toHaveBeenCalledTimes(1);
    expect(recordExternalRun.mock.calls[0]?.[0]).toMatchObject({ id: REPO_INSIGHTS_TASK_ID, errorMessage: "o/r: HTTP 502" });
  });

  it("runs every six hours", () => expect(repoInsightsSystemTask(async () => null).schedule).toEqual({ type: "interval", intervalMs: 6 * 60 * 60 * 1000 }));

  it("files a failure when the refresh throws", async () => {
    await repoInsightsSystemTask(async () => Promise.reject(new Error("gh missing"))).run();
    await settled();
    expect(recordExternalRun.mock.calls[0]?.[0]).toMatchObject({ errorMessage: "gh missing" });
  });
});

describe("the scheduled refresh over the real store listing", () => {
  it("refreshes the healthy store and still files the unreadable one", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "insights-task-"));
    const { insightsSyncer } = await import("../../../../server/git/insights-service.js");
    const { writeInsightsStore } = await import("../../../../server/git/insights-store.js");
    const { emptyInsightsStore } = await import("../../../../common/repoInsights.js");
    const start = vi.spyOn(insightsSyncer, "start").mockResolvedValue({ state: "idle", error: null });
    try {
      await writeInsightsStore(emptyInsightsStore("o/good"), dir);
      await mkdir(path.join(dir, "o__bad.json"));
      await repoInsightsSystemTask(() => refreshStoredInsights(dir)).run();
      await vi.waitFor(() => expect(recordExternalRun).toHaveBeenCalledTimes(1));
      expect(start.mock.calls.map(([repo]) => repo)).toEqual(["o/good"]);
      expect(recordExternalRun.mock.calls[0]?.[0]?.errorMessage).toContain("o__bad.json");
    } finally {
      start.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });

  // One file that cannot be read is filed as a failure, and does not stop the listing.
  it("files an unreadable store as a failure", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "insights-task-"));
    await mkdir(path.join(dir, "o__bad.json"));
    await repoInsightsSystemTask(() => refreshStoredInsights(dir)).run();
    await vi.waitFor(() => expect(recordExternalRun).toHaveBeenCalledTimes(1));
    expect(recordExternalRun.mock.calls[0]?.[0]?.errorMessage).toContain("o__bad.json");
    await rm(dir, { recursive: true, force: true });
  });

  // An unreadable stats directory is not an empty one; the refresh must not be filed as a success.
  it("files a failure when the stores cannot be listed", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "insights-task-"));
    const notADirectory = path.join(dir, "file");
    await writeFile(notADirectory, "x");
    await repoInsightsSystemTask(() => refreshStoredInsights(notADirectory)).run();
    // A real filesystem rejection is not ordered before any timer, so wait for the filing itself.
    await vi.waitFor(() => expect(recordExternalRun).toHaveBeenCalledTimes(1));
    expect(recordExternalRun.mock.calls[0]?.[0]?.errorMessage).toContain("cannot list insights stores");
    await rm(dir, { recursive: true, force: true });
  });
});

describe("syncEach", () => {
  it("runs the repos one after another and names each that failed", async () => {
    const order: string[] = [];
    const result = await syncEach(["a/one", "b/two", "c/three"], async (repo) => {
      order.push(repo);
      return repo === "b/two" ? { state: "failed", error: "HTTP 502" } : { state: "idle", error: null };
    });
    expect(order).toEqual(["a/one", "b/two", "c/three"]);
    expect(result).toBe("b/two: HTTP 502");
  });

  it("does not start a repo until the one before it has finished", async () => {
    const release: (() => void)[] = [];
    const started: string[] = [];
    const running = syncEach(["a/one", "b/two"], (repo) => {
      started.push(repo);
      return new Promise((resolve) => release.push(() => resolve({ state: "idle", error: null })));
    });
    await settled();
    expect(started).toEqual(["a/one"]);
    release[0]?.();
    await vi.waitFor(() => expect(started).toEqual(["a/one", "b/two"]));
    release[1]?.();
    expect(await running).toBeNull();
  });

  it("is null when every repo succeeded, or there were none", async () => {
    expect(await syncEach(["a/one"], async () => ({ state: "idle", error: null }))).toBeNull();
    expect(await syncEach([], async () => ({ state: "failed", error: "x" }))).toBeNull();
  });
});
