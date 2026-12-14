// @vitest-environment node
import { describe, it, expect } from "vitest";
import { currentUserTask, registerableUserTasks } from "../../../../server/backends/scheduler/user-task-entries.js";

const HOURLY = { type: "interval", intervalMs: 60 * 60 * 1000 } as const;
const DAILY = { type: "daily", time: "09:00" } as const;
const entry = { id: "a", name: "A", schedule: HOURLY, prompt: " go " };

describe("currentUserTask", () => {
  it("returns the task as the file states it now", () => {
    expect(currentUserTask([{ ...entry, prompt: "edited", name: "B" }], "a", HOURLY)).toEqual({ id: "a", name: "B", prompt: "edited", schedule: HOURLY });
  });

  it.each([
    ["missing", []],
    ["disabled", [{ ...entry, enabled: false }]],
    ["emptied", [{ ...entry, prompt: " " }]],
    ["on another schedule", [{ ...entry, schedule: DAILY }]],
    ["on another interval", [{ ...entry, schedule: { type: "interval", intervalMs: 1000 } }]],
  ])("is null when the task is %s", (_case, tasks: unknown[]) => {
    expect(currentUserTask(tasks, "a", HOURLY)).toBeNull();
  });

  it("is null when a daily task moved to another time", () => {
    expect(currentUserTask([{ ...entry, schedule: { type: "daily", time: "10:00" } }], "a", DAILY)).toBeNull();
  });

  it("follows a daily task whose time is unchanged", () => {
    expect(currentUserTask([{ ...entry, schedule: DAILY }], "a", DAILY)?.prompt).toBe("go");
  });

  it("takes the first registerable entry when an id repeats, as registration does", () => {
    const tasks = [
      { ...entry, prompt: " " },
      { ...entry, prompt: "first" },
      { ...entry, prompt: "second" },
    ];
    expect(currentUserTask(tasks, "a", HOURLY)?.prompt).toBe("first");
    expect(registerableUserTasks(tasks, () => undefined).map((task) => task.prompt)).toEqual(["first"]);
  });
});
