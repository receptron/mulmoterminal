// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createActiveAgents, type AgentHook } from "../../../../server/session/activity/active-agents";

const MINUTE_MS = 60_000;
const hook = (event: string, agentId?: string, backgroundTasks?: number): AgentHook => ({ event, agentId, turn: { backgroundTasks } });

function harness() {
  const clock = { nowMs: 0 };
  const connected = new Map<string, object>([["a", {}]]);
  const published: [string, number][] = [];
  const agents = createActiveAgents({
    connectedSessions: () => connected,
    publish: (id, count) => published.push([id, count]),
    now: () => clock.nowMs,
  });
  const countNow = (): number | undefined => {
    agents.tick();
    return published.filter(([id]) => id === "a").at(-1)?.[1];
  };
  return { agents, clock, connected, published, countNow };
}

describe("active agents", () => {
  it("counts each agent once, the main one included", () => {
    const h = harness();
    h.agents.note("a", hook("UserPromptSubmit"));
    h.agents.note("a", hook("PreToolUse"));
    ["x", "y", "x"].forEach((id) => h.agents.note("a", hook("PreToolUse", id)));
    expect(h.countNow()).toBe(3);
  });

  it("drops an agent a minute after its last report, and frees the session with the last one", () => {
    const h = harness();
    h.agents.note("a", hook("PreToolUse", "x"));
    h.clock.nowMs = MINUTE_MS / 2;
    h.agents.note("a", hook("PostToolUse", "y"));
    h.clock.nowMs = MINUTE_MS - 1;
    expect(h.countNow()).toBe(2);
    h.clock.nowMs = MINUTE_MS;
    expect(h.countNow()).toBe(1);
    h.clock.nowMs = MINUTE_MS * 2;
    expect(h.countNow()).toBe(0);
    expect(h.agents.trackedSessionCount()).toBe(0);
  });

  it.each([
    ["a turn that left nothing running", hook("Stop", undefined, 0), 0],
    ["a turn that lists no background work", hook("Stop"), 0],
    ["a turn that left background work", hook("Stop", undefined, 2), 2],
    ["a subagent's own stop", hook("Stop", "x"), 2],
    ["a notification", hook("Notification"), 2],
    ["an unknown event", hook("SessionStart", "z"), 2],
  ])("after %s", (_name, last, expected) => {
    const h = harness();
    h.agents.note("a", hook("PreToolUse"));
    h.agents.note("a", hook("PreToolUse", "x"));
    h.agents.note("a", last);
    expect(h.countNow()).toBe(expected);
  });

  it("keeps sessions apart", () => {
    const h = harness();
    h.agents.note("a", hook("PreToolUse", "x"));
    h.agents.note("b", hook("PreToolUse", "x"));
    h.agents.note("b", hook("Stop"));
    expect(h.countNow()).toBe(1);
  });

  it("tells a browser only when the count changes, and a new socket at once", () => {
    const h = harness();
    h.agents.note("a", hook("PreToolUse", "x"));
    h.agents.tick();
    h.agents.tick();
    expect(h.published).toEqual([["a", 1]]);
    h.connected.set("a", {});
    h.agents.tick();
    expect(h.published).toHaveLength(2);
  });

  it("tells a browser that comes back on the same socket record again", () => {
    const h = harness();
    const socket = {};
    h.connected.set("a", socket);
    h.agents.tick();
    h.connected.delete("a");
    h.agents.tick();
    h.connected.set("a", socket);
    h.agents.tick();
    expect(h.published).toHaveLength(2);
  });
});
