// @vitest-environment node
import { describe, it, expect } from "vitest";
import { firedBySubagent, runningBackgroundTasks, subagentIdOf } from "../../../../server/session/activity/background-tasks.js";

// The shape a Stop carried on Claude Code 2.1.345 (plans/feat-3977-background-work.md).
const shell = { id: "bar6swzcj", type: "shell", status: "running", description: "Sleep 45 seconds", command: "sleep 45" };
const agent = { id: "a4035d24dd0a0cff0", type: "subagent", status: "running", description: "probe", agent_type: "general-purpose" };
// Recorded on Claude Code 2.1.358 (plans/fix-4389-artifact-watch-not-background.md).
const artifactWatch = {
  id: "ss14f5gt0",
  type: "monitor",
  status: "running",
  description: "live updates for artifact https://claude.ai/artifact/GF3NvqG1NJpaPBDRxtxKEp (watch requested)",
};
const monitor = { id: "btd6t6qzm", type: "monitor", status: "running", description: "sleep 25 then echo done", command: "sleep 25; echo done" };

describe("runningBackgroundTasks", () => {
  it("counts the running entries of a list", () => {
    expect(runningBackgroundTasks([shell, agent])).toBe(2);
    expect(runningBackgroundTasks([shell])).toBe(1);
  });

  it("reads an empty list as none running", () => {
    expect(runningBackgroundTasks([])).toBe(0);
  });

  // Absent is "this body says nothing", which must not be read as "nothing is running".
  it.each([undefined, null, "running", 2, {}, { length: 1 }])("answers undefined when there is no list: %j", (value) => {
    expect(runningBackgroundTasks(value)).toBeUndefined();
  });

  it("does not count an entry whose status is not running", () => {
    expect(runningBackgroundTasks([{ ...shell, status: "completed" }, { ...agent, status: "pending" }, agent])).toBe(1);
  });

  it.each([null, "running", 1, [], { status: 1 }, { type: "shell" }])("does not count a malformed entry: %j", (entry) => {
    expect(runningBackgroundTasks([entry, shell])).toBe(1);
  });

  it("does not count a comment watch on an artifact", () => {
    expect(runningBackgroundTasks([artifactWatch])).toBe(0);
    expect(runningBackgroundTasks([artifactWatch, shell, monitor])).toBe(2);
  });

  it.each(["auto-armed on publish", "attached via /artifacts", "resume requested"])("does not count one that began another way: %s", (how) => {
    expect(runningBackgroundTasks([{ ...artifactWatch, description: `live updates for artifact https://claude.ai/artifact/x (${how})` }])).toBe(0);
  });

  it.each([
    ["a Monitor tool's command", monitor],
    ["a monitor with no command and its own description", { ...artifactWatch, description: "deploy events" }],
    ["a monitor whose description only mentions a watch", { ...artifactWatch, description: "log live updates for artifact x" }],
    ["a command described like a watch", { ...artifactWatch, command: "tail -f build.log" }],
    ["another type described like a watch", { ...artifactWatch, type: "shell" }],
    ["a monitor with no description", { ...artifactWatch, description: undefined }],
  ])("still counts %s", (_name, task) => {
    expect(runningBackgroundTasks([task])).toBe(1);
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
