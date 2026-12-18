// How the Automations screen orders, groups and describes scheduler tasks (#4014).
import { describe, it, expect } from "vitest";
import type { SchedulerTask, SchedulerTaskState } from "../../../common/schedulerTasks";
import {
  automationEntries,
  dailyInstant,
  describeSchedule,
  feedRefreshRoot,
  isFailing,
  lastRun,
  taskKind,
  nextRun,
  wontRun,
  type AutomationEntry,
} from "../../../src/composables/automationRows";
import { seededRandom } from "../../helpers/seededRandom";

const STATE: SchedulerTaskState = {
  taskId: "t",
  lastRunAt: "2026-12-13T20:00:00.000Z",
  lastRunResult: "success",
  lastErrorMessage: null,
  consecutiveFailures: 0,
  totalRuns: 1,
  nextScheduledAt: "2026-12-13T21:00:00.000Z",
};

// The moment every list in this file was "read": before STATE's next run.
const READ_AT_MS = Date.parse("2026-12-13T20:45:00.000Z");
const entriesAt = (tasks: readonly SchedulerTask[]): AutomationEntry[] => automationEntries(tasks, READ_AT_MS);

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
const failed = (state: Partial<SchedulerTaskState> = {}): Partial<SchedulerTask> => ({
  state: { ...STATE, lastRunResult: "error", consecutiveFailures: 1, ...state },
});
const feed = (root: string, over: Partial<SchedulerTask> = {}) => task(`system:feed-refresh:${root}`, over);

describe("taskKind", () => {
  it.each([
    [task("system:feed-refresh:/a"), "feed"],
    [task("system:google-calendar-sync"), "calendar"],
    [task("system.worklog"), "worklog"],
    [task("system.repo-insights"), "insights"],
    [task("system:something-new"), "system"],
    [task("x", { origin: "user" }), "user"],
    [task("skill.x", { origin: "skill" }), "skill"],
    // The prefix only counts for a system task: a user task cannot pose as a feed refresh.
    [task("system:feed-refresh:/a", { origin: "user" }), "user"],
  ])("%j is %s", (input, kind) => {
    expect(taskKind(input)).toBe(kind);
  });

  it("names a feed refresh by its directory, including one with a colon in it", () => {
    expect(feedRefreshRoot(feed("/Users/me/a:b"))).toBe("/Users/me/a:b");
  });
});

describe("isFailing", () => {
  it.each([
    ["the last run failed", task("a", failed()), true],
    ["it failed in a row though the last result reads otherwise", task("a", failed({ lastRunResult: "skipped", consecutiveFailures: 2 })), true],
    ["it succeeded", task("a"), false],
    ["it was skipped", task("a", { state: { ...STATE, lastRunResult: "skipped" } }), false],
    ["it has never run", task("a", { state: { ...STATE, lastRunAt: null, lastRunResult: null } }), false],
    ["it has no state", task("a", { state: null }), false],
    ["it is switched off, whatever its last run", task("a", { ...failed(), enabled: false }), false],
  ])("%s: %s", (_label, input, expected) => {
    expect(isFailing(input)).toBe(expected);
  });
});

const originOf = (id: string): SchedulerTask["origin"] => {
  if (id.startsWith("system")) return "system";
  return id.startsWith("skill") ? "skill" : "user";
};
const labelOf = (entry: AutomationEntry): string => (entry.type === "task" ? entry.task.id : `feeds(${entry.tasks.map((t) => t.id).join(",")})`);

describe("lastRun", () => {
  it("is the run when there was one", () => {
    expect(lastRun(STATE)).toEqual({ at: STATE.lastRunAt, result: "success" });
  });

  it.each([
    ["no state", null],
    ["the first-boot mark, a time with no result", { ...STATE, lastRunResult: null }],
    ["no time", { ...STATE, lastRunAt: null }],
  ])("is null for %s", (_label, state) => {
    expect(lastRun(state)).toBeNull();
  });
});

describe("automationEntries", () => {
  it("is empty for no tasks, and has no feed group when there is no feed refresh", () => {
    expect(entriesAt([])).toEqual([]);
    expect(entriesAt([task("system.worklog")]).map(labelOf)).toEqual(["system.worklog"]);
  });

  it("puts every feed refresh in one group, after the rest", () => {
    const entries = entriesAt([feed("/b"), task("system.worklog"), feed("/a"), task("u", { origin: "user" })]);
    expect(entries.map(labelOf)).toEqual(["u", "system.worklog", "feeds(system:feed-refresh:/a,system:feed-refresh:/b)"]);
  });

  it("puts failing entries first, and a group with a failing member counts as failing", () => {
    const entries = entriesAt([task("u", { origin: "user" }), feed("/a"), feed("/b", failed()), task("system:google-calendar-sync", failed())]);
    expect(entries.map(labelOf)).toEqual(["system:google-calendar-sync", "feeds(system:feed-refresh:/b,system:feed-refresh:/a)", "u"]);
  });

  it("summarises a group: failing count, latest run, soonest next run, ignoring a member that never ran", () => {
    const [group] = entriesAt([
      feed("/a", { state: { ...STATE, lastRunAt: "2026-12-13T19:00:00.000Z", nextScheduledAt: "2026-12-13T22:00:00.000Z" } }),
      feed("/b", failed({ lastRunAt: "2026-12-13T20:30:00.000Z", nextScheduledAt: "2026-12-13T21:30:00.000Z" })),
      feed("/c", { state: null }),
    ]);
    // Next is the hourly schedule's window after the read, whatever the saved times say.
    expect(group).toMatchObject({ type: "feedGroup", failingCount: 1, lastRunAt: "2026-12-13T20:30:00.000Z", nextScheduledAt: "2026-12-13T21:00:00.000Z" });
  });

  it("leaves a group's last run empty when no member has run, the first-boot mark included", () => {
    const [group] = entriesAt([feed("/a", { state: null }), feed("/b", { state: { ...STATE, lastRunResult: null, nextScheduledAt: null } })]);
    expect(group).toMatchObject({ lastRunAt: null, failingCount: 0 });
  });

  it("does not reorder the list it was given", () => {
    const input = [feed("/b"), task("u", { origin: "user" })];
    entriesAt(input);
    expect(input.map((t) => t.id)).toEqual(["system:feed-refresh:/b", "u"]);
  });

  // Generated lists: whatever the mix, every task is shown exactly once and nothing failing sits below
  // something that is not.
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("holds for a generated list (seed %i)", (seed) => {
    const random = seededRandom(seed);
    const ids = ["system:feed-refresh:/a", "system:feed-refresh:/b", "system:google-calendar-sync", "system.worklog", "system:x", "u1", "u2", "skill.s"];
    const tasks = ids
      .filter(() => random.below(4) > 0)
      .map((id) => {
        const origin = originOf(id);
        const over: Partial<SchedulerTask> = random.below(3) === 0 ? failed({ consecutiveFailures: random.below(3) }) : {};
        return task(id, { origin, enabled: random.below(5) > 0, ...over });
      });
    const entries = entriesAt(tasks);
    const shown = entries.flatMap((entry) => (entry.type === "task" ? [entry.task.id] : entry.tasks.map((t) => t.id)));
    expect([...shown].sort()).toEqual(tasks.map((t) => t.id).sort());
    const failingFlags = entries.map((entry) => (entry.type === "task" ? entry.failing : entry.failingCount > 0));
    expect(failingFlags.indexOf(false) === -1 || !failingFlags.slice(failingFlags.indexOf(false)).includes(true)).toBe(true);
    expect(entries.filter((entry) => entry.type === "feedGroup").length).toBeLessThanOrEqual(1);
  });
});

describe("describeSchedule", () => {
  it.each([
    [
      { type: "interval", intervalMs: 3_600_000 },
      { type: "interval", amount: 1, unit: "hour" },
    ],
    [
      { type: "interval", intervalMs: 21_600_000 },
      { type: "interval", amount: 6, unit: "hour" },
    ],
    [
      { type: "interval", intervalMs: 86_400_000 },
      { type: "interval", amount: 1, unit: "day" },
    ],
    [
      { type: "interval", intervalMs: 90_000_000 },
      { type: "interval", amount: 25, unit: "hour" },
    ],
    [
      { type: "interval", intervalMs: 1_800_000 },
      { type: "interval", amount: 30, unit: "minute" },
    ],
    [
      { type: "interval", intervalMs: 90_000 },
      { type: "interval", amount: 90, unit: "second" },
    ],
    [
      { type: "interval", intervalMs: 1_500 },
      { type: "interval", amount: 1.5, unit: "second" },
    ],
    [
      { type: "interval", intervalMs: 1 },
      { type: "interval", amount: 0.001, unit: "second" },
    ],
    [
      { type: "daily", time: "20:00" },
      { type: "daily", utcHour: 20, utcMinute: 0 },
    ],
    [
      { type: "daily", time: "00:59" },
      { type: "daily", utcHour: 0, utcMinute: 59 },
    ],
  ] as const)("%j is %j", (schedule, expected) => {
    expect(describeSchedule(schedule)).toEqual(expected);
  });

  it.each(["24:00", "23:60", "9:00", "09:5", "09:00:00", "ab:cd", "", ":", "-1:00", "1.5:00", "+1:00", " 1:00", "01:+5", "1e:00", "０１:００"])(
    "an unreadable daily time %j is unknown",
    (time) => {
      expect(describeSchedule({ type: "daily", time })).toEqual({ type: "unknown" });
    },
  );

  it("calls no schedule unknown", () => {
    expect(describeSchedule(null)).toEqual({ type: "unknown" });
  });
});

describe("nextRun", () => {
  // READ_AT_MS is 20:45 UTC.
  const hourly = (over: Partial<SchedulerTask> = {}): SchedulerTask =>
    task("system.worklog", { schedule: { type: "interval", intervalMs: 3_600_000 }, ...over });

  it("is the schedule's first window from the read, epoch-aligned for an interval", () => {
    expect(nextRun(hourly(), READ_AT_MS)).toBe("2026-12-13T21:00:00.000Z");
    // A read exactly on a window shows the following one, as core computes it (from now + 1 ms).
    expect(nextRun(hourly({ schedule: { type: "interval", intervalMs: 900_000 } }), READ_AT_MS)).toBe("2026-12-13T21:00:00.000Z");
    expect(nextRun(hourly({ schedule: { type: "interval", intervalMs: 600_000 } }), READ_AT_MS)).toBe("2026-12-13T20:50:00.000Z");
  });

  it("is today's daily time in UTC while it is ahead, tomorrow's once it passed", () => {
    expect(nextRun(task("u", { origin: "user", prompt: "p", schedule: { type: "daily", time: "22:00" } }), READ_AT_MS)).toBe("2026-12-13T22:00:00.000Z");
    expect(nextRun(task("u", { origin: "user", prompt: "p", schedule: { type: "daily", time: "03:00" } }), READ_AT_MS)).toBe("2026-12-14T03:00:00.000Z");
  });

  it("follows the current schedule, not the saved time an earlier schedule left behind", () => {
    // Worklog went from every 6 h to every 1 h; the state still says 00:00 next day (6 h aligned).
    const saved: SchedulerTaskState = { ...STATE, nextScheduledAt: "2026-12-14T00:00:00.000Z" };
    expect(nextRun(hourly({ state: saved }), READ_AT_MS)).toBe("2026-12-13T21:00:00.000Z");
    // A window missed while the server was down is not a next run either.
    expect(nextRun(hourly({ state: { ...STATE, nextScheduledAt: "2026-12-13T18:00:00.000Z" } }), READ_AT_MS)).toBe("2026-12-13T21:00:00.000Z");
  });

  it.each([
    ["switched off", hourly({ enabled: false })],
    ["refused by the scheduler", task("u", { origin: "user", prompt: "  ", schedule: { type: "daily", time: "03:00" } })],
    ["without a readable schedule", hourly({ schedule: null })],
    ["with an invalid daily time", hourly({ schedule: { type: "daily", time: "+1:00" } })],
    ["whose next window lies beyond the Date range", hourly({ schedule: { type: "interval", intervalMs: 1e16 } })],
  ])("is nothing for a task %s", (_label, input) => {
    expect(nextRun(input, READ_AT_MS)).toBeNull();
  });

  it("gives the feed group the soonest of its directories' next runs", () => {
    const [group] = entriesAt([
      feed("/a", { schedule: { type: "interval", intervalMs: 3_600_000 } }),
      feed("/b", { schedule: { type: "interval", intervalMs: 600_000 } }),
    ]);
    expect(group).toMatchObject({ nextScheduledAt: "2026-12-13T20:50:00.000Z" });
  });
});

describe("automationEntries keys", () => {
  it("gives every row a distinct key, counting repeats of one origin and id in the server's order", () => {
    const entries = entriesAt([task("a", { origin: "user" }), task("a", { origin: "user" }), task("a"), task("system:feed-refresh:/a")]);
    const keys = entries.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(["task:user:a:0", "task:user:a:1", "task:system:a:0", "group:feed"]));
  });
});

describe("wontRun", () => {
  const user = (over: Partial<SchedulerTask>): SchedulerTask => task("u", { origin: "user", prompt: "p", schedule: { type: "daily", time: "03:00" }, ...over });
  it.each([
    ["a complete user task", user({}), false],
    ["a blank prompt", user({ prompt: "  \n " }), true],
    ["no prompt", user({ prompt: null }), true],
    ["an invalid daily time", user({ schedule: { type: "daily", time: "+1:00" } }), true],
    ["no readable schedule", user({ schedule: null }), true],
    ["a switched-off one, which is Off rather than broken", user({ prompt: null, enabled: false }), false],
    ["a built-in task without a prompt", task("system.worklog"), false],
  ])("%s → %s", (_label, input, expected) => {
    expect(wontRun(input)).toBe(expected);
  });
});

describe("dailyInstant", () => {
  it("is the UTC time on the UTC date of now, whatever the hour of now", () => {
    expect(dailyInstant(20, 0, new Date("2026-12-13T23:59:00.000Z")).toISOString()).toBe("2026-12-13T20:00:00.000Z");
    expect(dailyInstant(5, 30, new Date("2026-12-14T00:00:00.000Z")).toISOString()).toBe("2026-12-14T05:30:00.000Z");
  });
});
