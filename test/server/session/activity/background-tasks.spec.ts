// @vitest-environment node
import { describe, it, expect } from "vitest";
import { countOf, firedBySubagent, runningTasksOf, subagentIdOf } from "../../../../server/session/activity/background-tasks.js";

// The shape a Stop carried on Claude Code 2.1.345 (plans/feat-3977-background-work.md).
const shell = { id: "bar6swzcj", type: "shell", status: "running", description: "Sleep 45 seconds", command: "sleep 45" };
const agent = { id: "a4035d24dd0a0cff0", type: "subagent", status: "running", description: "probe", agent_type: "general-purpose" };

describe("runningTasksOf", () => {
  it("counts the running entries of a list", () => {
    expect(countOf(runningTasksOf([shell, agent]))).toBe(2);
    expect(countOf(runningTasksOf([shell]))).toBe(1);
  });

  it("reads an empty list as none running", () => {
    expect(countOf(runningTasksOf([]))).toBe(0);
  });

  // Absent is "this body says nothing", which must not be read as "nothing is running".
  it.each([undefined, null, "running", 2, {}, { length: 1 }])("answers undefined when there is no list: %j", (value) => {
    expect(countOf(runningTasksOf(value))).toBeUndefined();
  });

  it("does not count an entry whose status is not running", () => {
    expect(countOf(runningTasksOf([{ ...shell, status: "completed" }, { ...agent, status: "pending" }, agent]))).toBe(1);
  });

  it.each([null, "running", 1, [], { status: 1 }, { type: "shell" }])("does not count a malformed entry: %j", (entry) => {
    expect(countOf(runningTasksOf([entry, shell]))).toBe(1);
  });
});

describe("runningTasksOf, by what may be a server", () => {
  it("names the shells, one without an id as well, and counts everything else as work", () => {
    expect(runningTasksOf([shell, agent, { ...shell, id: 7 }, { type: "monitor", id: "m1", status: "running" }])).toEqual({
      shells: ["bar6swzcj", ""],
      others: 2,
    });
  });
});

describe("subagentIdOf", () => {
  it("is the agent id a subagent's hook carries", () => {
    expect(subagentIdOf("a4035d24dd0a0cff0")).toBe("a4035d24dd0a0cff0");
  });

  it.each([undefined, null, "", 1, {}, ["a"]])("is undefined (the main agent) without a usable agent id: %j", (value) => {
    expect(subagentIdOf(value)).toBeUndefined();
  });
});

describe("firedBySubagent", () => {
  it("is true for a hook carrying an agent id", () => {
    expect(firedBySubagent("a4035d24dd0a0cff0")).toBe(true);
  });

  it.each([undefined, null, "", 1, {}, ["a"]])("is false without a usable agent id: %j", (value) => {
    expect(firedBySubagent(value)).toBe(false);
  });
});
