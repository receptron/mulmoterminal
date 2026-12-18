// The Automations screen (#4014): failing tasks first, feed refreshes folded into one row, a task's
// history asked for by the id the log files it under, and a failed read said as a failure.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
const { mountUnderOverlay } = await import("../underOverlay");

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

// Every list is read at this moment: after STATE's last run, before its next one.
const READ_AT = "2026-12-13T20:30:00.000Z";

beforeEach(() => {
  api.tasks.length = 0;
  api.history.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(READ_AT));
});

afterEach(() => {
  vi.useRealTimers();
});

const moment = (iso: string): string =>
  new Date(iso).toLocaleString("en", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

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

  it("shows the schedule's next window, not a saved time a missed run or an older schedule left", async () => {
    answerTasks([task("system.worklog", { state: { ...STATE, taskId: "system.worklog", nextScheduledAt: "2026-12-13T18:00:00.000Z" } })]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const row = wrapper.get("[data-testid='automation-task-system.worklog']").text();
    expect(row).toContain(`Next ${moment("2026-12-13T21:00:00.000Z")}`);
    expect(row).not.toContain(moment("2026-12-13T18:00:00.000Z"));
  });

  it("says a failed history read, and shows the runs when the next read works", async () => {
    answerTasks([USER]);
    api.history
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([
        { taskId: "user.a", startedAt: "2026-12-13T20:00:00.000Z", result: "success", durationMs: 850, trigger: "manual", errorMessage: null },
      ]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const button = (): ReturnType<typeof wrapper.get> => wrapper.get("[data-testid=automation-task-a] button");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=automation-details]").text()).toContain("Could not read this task's runs.");
    await button().trigger("click");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=automation-details]").text()).not.toContain("Could not read");
    const cells = wrapper.findAll("[data-testid=automation-history] tbody td").map((cell) => cell.text());
    expect(cells).toEqual([moment("2026-12-13T20:00:00.000Z"), "succeeded", "850ms", "by hand", ""]);
  });

  it("shows a task's schedule, last and next run, description, total and the history cap", async () => {
    const described = task("system:google-calendar-sync", {
      description: "Writes the day's journal",
      schedule: { type: "interval", intervalMs: 3_600_000 },
      state: { ...STATE, taskId: "system:google-calendar-sync", lastRunAt: "2026-12-13T19:10:00.000Z", totalRuns: 7 },
    });
    answerTasks([described]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const row = (): string => wrapper.get("[data-testid='automation-task-system:google-calendar-sync']").text();
    expect(row()).toContain("Every 1 h");
    expect(row()).toContain(`Last run, for the ${moment("2026-12-13T19:10:00.000Z")} slot: succeeded`);
    expect(row()).toContain(`Next ${moment("2026-12-13T21:00:00.000Z")}`);
    await wrapper.get("[data-testid='automation-task-system:google-calendar-sync'] button").trigger("click");
    await flushPromises();
    const details = wrapper.get("[data-testid=automation-details]").text();
    expect(details).toContain("Writes the day's journal");
    expect(details).toContain("7 runs in all");
    expect(details).toContain("Up to 20 latest runs today (UTC)");
  });

  it("names a built-in task's last run by its slot, a user task's by its start, and history by start", async () => {
    // A catch-up run on the 13th for the 11th's slot: state holds the slot, the log the start.
    const caughtUp = task("system:google-calendar-sync", { state: { ...STATE, taskId: "system:google-calendar-sync", lastRunAt: "2026-12-11T10:00:00.000Z" } });
    answerTasks([caughtUp, USER]);
    api.history.mockResolvedValue([
      {
        taskId: "system:google-calendar-sync",
        startedAt: "2026-12-13T10:45:00.000Z",
        result: "success",
        durationMs: 5,
        trigger: "catch-up",
        errorMessage: null,
      },
    ]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.get("[data-testid='automation-task-system:google-calendar-sync']").text()).toContain(
      `Last run, for the ${moment("2026-12-11T10:00:00.000Z")} slot: succeeded`,
    );
    expect(wrapper.get("[data-testid=automation-task-a]").text()).toContain(`Last run ${moment(STATE.lastRunAt ?? "")} succeeded`);
    await wrapper.get("[data-testid='automation-task-system:google-calendar-sync'] button").trigger("click");
    await flushPromises();
    const history = wrapper.get("[data-testid=automation-history]");
    expect(history.get("thead").text()).toContain("Started");
    expect(history.get("tbody").text()).toContain(moment("2026-12-13T10:45:00.000Z"));
  });

  it("claims neither a slot nor a start for the worklog's last record, which can be either", async () => {
    const failedLate: SchedulerTaskState = {
      ...STATE,
      taskId: "system.worklog",
      lastRunAt: "2026-12-13T10:45:00.000Z",
      lastRunResult: "error",
      consecutiveFailures: 1,
    };
    answerTasks([task("system.worklog", { state: failedLate })]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const row = wrapper.get("[data-testid='automation-task-system.worklog']").text();
    expect(row).toContain(`Last record ${moment("2026-12-13T10:45:00.000Z")} failed`);
    expect(row).not.toContain("slot");
  });

  it("reads the list again each time the kept screen is shown again, without Refresh", async () => {
    answerTasks([USER], [USER, BROKEN]);
    const { wrapper, showAgain } = mountUnderOverlay(AutomationsPane, {});
    await flushPromises();
    expect(rowIds(wrapper)).toEqual(["automation-task-a"]);
    await showAgain();
    expect(rowIds(wrapper)).toEqual(["automation-task-system:google-calendar-sync", "automation-task-a"]);
  });

  it("shows the full folder path or the task id once a row is opened", async () => {
    const longRoot = `/Users/someone/work/${"very-long-shared-prefix/".repeat(6)}project-b`;
    answerTasks([task("x1", { origin: "user", name: "", prompt: "p", state: { ...STATE, taskId: "user.x1" } }), task(`system:feed-refresh:${longRoot}`)]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid=automation-task-x1] button").trigger("click");
    await wrapper.get("[data-testid=automation-feed-group] button").trigger("click");
    await wrapper.get(`[data-testid='automation-task-system:feed-refresh:${longRoot}'] button`).trigger("click");
    await flushPromises();
    expect(wrapper.findAll("[data-testid=automation-identity]").map((line) => line.text())).toEqual(["x1", longRoot]);
  });

  it("says what a worklog success means, and only for the worklog", async () => {
    answerTasks([task("system.worklog"), task("system:google-calendar-sync")]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid='automation-task-system.worklog'] button").trigger("click");
    await wrapper.get("[data-testid='automation-task-system:google-calendar-sync'] button").trigger("click");
    await flushPromises();
    const notes = wrapper.findAll("[data-testid=automation-worklog-note]");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.text()).toContain("chat was started");
  });

  // The insights refresh is dispatched like the worklog: a later failure is a record of its own,
  // so its last run is not claimed for a slot.
  it("treats the insights refresh as a detached run, with its own note", async () => {
    answerTasks([task("system.repo-insights"), task("system:google-calendar-sync")]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    await wrapper.get("[data-testid='automation-task-system.repo-insights'] button").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=automation-insights-note]").text()).toContain("refresh was started");
    expect(wrapper.find("[data-testid=automation-worklog-note]").exists()).toBe(false);
    expect(wrapper.get("[data-testid='automation-task-system.repo-insights']").text()).not.toContain("slot");
  });

  it("flags a user task the scheduler would refuse to register", async () => {
    answerTasks([{ ...USER, prompt: "   " }, task("b", { origin: "user", prompt: "p", schedule: { type: "daily", time: "+1:00" }, state: null })]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.findAll("[data-testid=automation-wont-run]")).toHaveLength(2);
    // The blank-prompt one still carries a next time from its last registration; it is not shown.
    expect(wrapper.get("[data-testid=automation-task-a]").text()).not.toContain("Next");
  });

  it("keeps an open row with its own task when tasks.json repeats an id and the order flips", async () => {
    const off = task("a", { origin: "user", name: "copy A", prompt: "first", enabled: false, state: { ...STATE, taskId: "user.a" } });
    const on = task("a", { origin: "user", name: "copy B", prompt: "second", state: { ...STATE, taskId: "user.a" } });
    const failingState: SchedulerTaskState = { ...STATE, taskId: "user.a", lastRunResult: "error", consecutiveFailures: 1 };
    // By name "copy A" leads; once B fails, B leads.
    answerTasks([off, on], [off, { ...on, state: failingState }]);
    api.history.mockResolvedValue([]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const rows = (): ReturnType<typeof wrapper.findAll> => wrapper.findAll("[data-testid=automation-task-a]");
    expect(rows()[0]?.text()).toContain("copy A");
    await rows()[0]?.get("button").trigger("click");
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    expect(rows()[0]?.text()).toContain("copy B");
    expect(rows()[0]?.find("[data-testid=automation-details]").exists()).toBe(false);
    expect(rows()[1]?.get("[data-testid=automation-details]").text()).toContain("first");
  });

  it("shows Loading, not the previous table, while a reopened row's history is read again", async () => {
    answerTasks([USER]);
    const retry = deferred<SchedulerLogEntry[] | null>();
    api.history
      .mockResolvedValueOnce([
        { taskId: "user.a", startedAt: "2026-12-12T20:00:00.000Z", result: "success", durationMs: 5, trigger: "manual", errorMessage: null },
      ])
      .mockReturnValueOnce(retry.promise);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const button = (): ReturnType<typeof wrapper.get> => wrapper.get("[data-testid=automation-task-a] button");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=automation-history]").exists()).toBe(true);
    await button().trigger("click");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=automation-history]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=automation-details]").text()).toContain("Loading");
    retry.resolve([]);
    await flushPromises();
    expect(wrapper.get("[data-testid=automation-details]").text()).toContain("No runs recorded");
  });

  it("says when a task ran, how it went, when it runs next, and how many times it has failed", async () => {
    const firstBoot: SchedulerTaskState = { ...STATE, taskId: "system.worklog", lastRunResult: null };
    const failedFeed: SchedulerTaskState = { ...STATE, taskId: "system:feed-refresh:/p1", lastRunResult: "error", consecutiveFailures: 1 };
    answerTasks([BROKEN, task("system.worklog", { state: firstBoot }), FEEDS[0] ?? USER, task("system:feed-refresh:/p1", { state: failedFeed })]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    const broken = wrapper.get("[data-testid='automation-task-system:google-calendar-sync']").text();
    expect(broken).toContain("Failed 3 in a row");
    expect(broken).toMatch(/Last run, for the .+ slot: failed/);
    expect(broken).toContain("Next");
    expect(wrapper.get("[data-testid='automation-task-system.worklog']").text()).toContain("Not run yet");
    const group = wrapper.get("[data-testid=automation-feed-group]").text();
    expect(group).toContain("2 folders");
    expect(group).toContain("1 failing");
    expect(group).toContain("Latest slot run");
    expect(group).toContain("Next");
  });
});
