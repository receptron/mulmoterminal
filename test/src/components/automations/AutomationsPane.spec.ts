// The Automations screen (#4014): failing tasks first, feed refreshes folded into one row, a task's
// history asked for by the id the log files it under, and a failed read said as a failure.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import type { SchedulerLogEntry, SchedulerTask, SchedulerTaskState } from "../../../../common/schedulerTasks";

const api = vi.hoisted(() => {
  const tasks: Promise<SchedulerTask[] | null>[] = [];
  return { tasks, history: vi.fn<(id: string) => Promise<SchedulerLogEntry[] | null>>() };
});
vi.mock("../../../../src/composables/automationsApi", () => ({
  loadSchedulerTasks: () => api.tasks.shift() ?? Promise.resolve(null),
  loadTaskHistory: api.history,
  TASK_HISTORY_LIMIT: 20,
}));

const answerTasks = (...reads: (SchedulerTask[] | null)[]): void => {
  api.tasks.push(...reads.map((read) => Promise.resolve(read)));
};

/** A read the test settles by hand, to put two reads' answers in either order. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  const settle: { resolve: (value: T) => void } = { resolve: () => undefined };
  const promise = new Promise<T>((resolve) => {
    settle.resolve = resolve;
  });
  return { promise, resolve: (value) => settle.resolve(value) };
}

const AutomationsPane = (await import("../../../../src/components/automations/AutomationsPane.vue")).default;

const STATE: SchedulerTaskState = {
  taskId: "",
  lastRunAt: "2026-12-13T20:00:00.000Z",
  lastRunResult: "success",
  lastErrorMessage: null,
  consecutiveFailures: 0,
  totalRuns: 4,
  nextScheduledAt: "2026-12-13T21:00:00.000Z",
};

const task = (id: string, over: Partial<SchedulerTask> = {}): SchedulerTask => ({
  id,
  name: id,
  description: "",
  origin: "system",
  schedule: { type: "interval", intervalMs: 3_600_000 },
  enabled: true,
  prompt: null,
  state: { ...STATE, taskId: id },
  ...over,
});
const USER = task("a", { origin: "user", name: "news", prompt: "summarise the news", state: { ...STATE, taskId: "user.a" } });
const BROKEN = task("system:google-calendar-sync", {
  state: { ...STATE, taskId: "system:google-calendar-sync", lastRunResult: "error", consecutiveFailures: 3, lastErrorMessage: "token expired" },
});
const FEEDS = ["/w", "/p1", "/p2"].map((root) => task(`system:feed-refresh:${root}`));

const rowIds = (wrapper: ReturnType<typeof mount>): string[] =>
  wrapper.findAll("[data-testid=automations-pane] > ul > li").map((li) => li.attributes("data-testid") ?? "");

beforeEach(() => {
  api.tasks = [];
  api.history.mockReset();
});

describe("AutomationsPane", () => {
  it("lists the failing task first with its error, and folds the feed refreshes into one row", async () => {
    answerTasks([...FEEDS, USER, BROKEN]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(rowIds(wrapper)).toEqual(["automation-task-system:google-calendar-sync", "automation-task-a", "automation-feed-group"]);
    expect(wrapper.get("[data-testid=automations-summary]").text()).toContain("5");
    expect(wrapper.get("[data-testid='automation-task-system:google-calendar-sync']").text()).toContain("token expired");
    expect(wrapper.findAll("[data-testid^='automation-task-system:feed-refresh']")).toHaveLength(0);
  });

  it("opens the feed group onto one row per directory", async () => {
    answerTasks(FEEDS);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid=automation-feed-group] button").trigger("click");
    expect(wrapper.findAll("[data-testid^='automation-task-system:feed-refresh']").map((row) => row.text())).toEqual([
      expect.stringContaining("/p1"),
      expect.stringContaining("/p2"),
      expect.stringContaining("/w"),
    ]);
  });

  it("asks for a user task's history by the id its runs are logged under, and shows the prompt", async () => {
    answerTasks([USER]);
    api.history.mockResolvedValue([
      { taskId: "user.a", startedAt: "2026-12-13T20:00:18.710Z", result: "error", durationMs: 1_200, trigger: "scheduled", errorMessage: "boom" },
    ]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid=automation-task-a] button").trigger("click");
    await flushPromises();
    expect(api.history).toHaveBeenCalledWith("user.a");
    expect(wrapper.get("[data-testid=automation-details]").text()).toContain("summarise the news");
    expect(wrapper.get("[data-testid=automation-history]").text()).toContain("boom");
  });

  it("says a read failed rather than showing an empty list, and keeps the list through a failed re-read", async () => {
    answerTasks(null);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.text()).toContain("Could not read");
    expect(wrapper.findAll("li")).toHaveLength(0);

    answerTasks([USER], null);
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Could not read");
    expect(rowIds(wrapper)).toEqual(["automation-task-a"]);
  });

  it("shows a switched-off task as off and never as failing", async () => {
    answerTasks([{ ...BROKEN, enabled: false }]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.findAll("[data-testid=automation-failing]")).toHaveLength(0);
    expect(wrapper.get("[data-testid=automations-summary]").text()).not.toMatch(/failing/);
    const row = wrapper.get("[data-testid='automation-task-system:google-calendar-sync']");
    expect(row.text()).toContain("Off");
    expect(row.text()).not.toContain("Next");
  });

  it("keeps a Refresh clicked during a slow read, and ignores the older answer when it lands last", async () => {
    const first = deferred<SchedulerTask[] | null>();
    const second = deferred<SchedulerTask[] | null>();
    api.tasks.push(first.promise, second.promise);
    const wrapper = mount(AutomationsPane);
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    second.resolve([USER, BROKEN]);
    await flushPromises();
    first.resolve([USER]);
    await flushPromises();
    expect(rowIds(wrapper)).toEqual(["automation-task-system:google-calendar-sync", "automation-task-a"]);
  });

  it("reads an open row's history again when a refresh replaces its task, keeping only the newest answer", async () => {
    answerTasks([USER], [{ ...USER }]);
    const older = deferred<SchedulerLogEntry[] | null>();
    const newer = deferred<SchedulerLogEntry[] | null>();
    api.history.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid=automation-task-a] button").trigger("click");
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    expect(api.history).toHaveBeenCalledTimes(2);
    newer.resolve([{ taskId: "user.a", startedAt: "2026-12-13T20:00:00.000Z", result: "success", durationMs: 5, trigger: "manual", errorMessage: null }]);
    await flushPromises();
    older.resolve(null);
    await flushPromises();
    expect(wrapper.find("[data-testid=automation-history]").exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Could not read this task");
  });

  it("asks for no history for a task without state, and does not sit on Loading", async () => {
    answerTasks([{ ...USER, state: null }]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid=automation-task-a] button").trigger("click");
    await flushPromises();
    expect(api.history).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=automation-details]").text()).not.toContain("Loading");
  });

  it("does not hand an open row to another task when a user task shares a built-in's id and the order flips", async () => {
    const user = task("system.worklog", { origin: "user", prompt: "mine", state: { ...STATE, taskId: "user.system.worklog" } });
    const builtin = task("system.worklog");
    const failingState: SchedulerTaskState = { ...STATE, taskId: "system.worklog", lastRunResult: "error", consecutiveFailures: 1 };
    // A user task sorts before a built-in, until the built-in starts failing and leads instead.
    answerTasks([builtin, user], [{ ...builtin, state: failingState }, user]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const rows = (): ReturnType<typeof wrapper.findAll> => wrapper.findAll("[data-testid='automation-task-system.worklog']");
    expect(rows()[0]?.text()).toContain("Task");
    await rows()[0]?.get("button").trigger("click");
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    expect(rows()[0]?.find("[data-testid=automation-details]").exists()).toBe(false);
    expect(rows()[1]?.get("[data-testid=automation-details]").text()).toContain("mine");
  });

  it("flags a user task the scheduler would refuse to register", async () => {
    answerTasks([{ ...USER, prompt: "   " }, task("b", { origin: "user", prompt: "p", schedule: { type: "daily", time: "+1:00" }, state: null })]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.findAll("[data-testid=automation-wont-run]")).toHaveLength(2);
  });
});
