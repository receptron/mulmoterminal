// The Automations screen (#4014): failing tasks first, feed refreshes folded into one row, a task's
// history asked for by the id the log files it under, and a failed read said as a failure.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import type { SchedulerLogEntry, SchedulerTask, SchedulerTaskState } from "../../../../common/schedulerTasks";

const api = vi.hoisted(() => ({
  tasks: [] as (SchedulerTask[] | null)[],
  history: vi.fn<(id: string) => Promise<SchedulerLogEntry[] | null>>(),
}));
vi.mock("../../../../src/composables/automationsApi", () => ({
  loadSchedulerTasks: () => Promise.resolve(api.tasks.shift() ?? null),
  loadTaskHistory: api.history,
}));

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
    api.tasks.push([...FEEDS, USER, BROKEN]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(rowIds(wrapper)).toEqual(["automation-task-system:google-calendar-sync", "automation-task-a", "automation-feed-group"]);
    expect(wrapper.get("[data-testid=automations-summary]").text()).toContain("5");
    expect(wrapper.get("[data-testid='automation-task-system:google-calendar-sync']").text()).toContain("token expired");
    expect(wrapper.findAll("[data-testid^='automation-task-system:feed-refresh']")).toHaveLength(0);
  });

  it("opens the feed group onto one row per directory", async () => {
    api.tasks.push(FEEDS);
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
    api.tasks.push([USER]);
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
    api.tasks.push(null);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.text()).toContain("Could not read");
    expect(wrapper.findAll("li")).toHaveLength(0);

    api.tasks.push([USER], null);
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    await wrapper.get("[data-testid=automations-refresh]").trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Could not read");
    expect(rowIds(wrapper)).toEqual(["automation-task-a"]);
  });

  it("shows a switched-off task as off and never as failing", async () => {
    api.tasks.push([{ ...BROKEN, enabled: false }]);
    const wrapper = mount(AutomationsPane);
    await flushPromises();
    expect(wrapper.findAll("[data-testid=automation-failing]")).toHaveLength(0);
    expect(wrapper.get("[data-testid=automations-summary]").text()).not.toMatch(/failing/);
  });
});
