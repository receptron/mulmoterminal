// The Automations screen's two reads, at the fetch level: which URL each asks, and that a refused
// answer comes back as `null` (a failure) rather than as an empty list.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSchedulerTasks, loadTaskHistory, TASK_HISTORY_LIMIT } from "../../../src/composables/automationsApi";

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
const requestedUrl = (): string => String(vi.mocked(fetch).mock.calls[0]?.[0]);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadSchedulerTasks", () => {
  it("reads /api/scheduler/tasks", async () => {
    answer(200, { tasks: [{ id: "a", origin: "user", prompt: "p" }] });
    expect((await loadSchedulerTasks())?.map((task) => task.id)).toEqual(["a"]);
    expect(requestedUrl()).toBe("/api/scheduler/tasks");
  });

  it("is null for a refused answer and for an unreachable server", async () => {
    answer(500, { error: "no" });
    expect(await loadSchedulerTasks()).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("network"))),
    );
    expect(await loadSchedulerTasks()).toBeNull();
  });
});

describe("loadTaskHistory", () => {
  it("asks for one task by its log id, encoded, with the limit, and returns its runs", async () => {
    const run = {
      taskId: "system:feed-refresh:/a b&c",
      startedAt: "2026-12-13T20:00:00.000Z",
      result: "error",
      durationMs: 12,
      trigger: "scheduled",
      errorMessage: "boom",
    };
    answer(200, { logs: [run] });
    expect(await loadTaskHistory("system:feed-refresh:/a b&c")).toEqual([run]);
    const url = new URL(requestedUrl(), "https://host.invalid");
    expect(url.pathname).toBe("/api/scheduler/logs");
    expect(url.searchParams.get("taskId")).toBe("system:feed-refresh:/a b&c");
    expect(url.searchParams.get("limit")).toBe(String(TASK_HISTORY_LIMIT));
  });

  it("is null for a refused answer", async () => {
    answer(500, { error: "failed to read scheduler logs" });
    expect(await loadTaskHistory("user.a")).toBeNull();
  });
});
