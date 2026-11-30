// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { agentHeard, atStartupScreen, forgetAgentStartup, noteAgentHook, noteAgentStarted } from "../../../server/session/agent-startup.js";

const SESSION = "0b7d2c1e-1111-4222-8333-944455556666";

beforeEach(() => forgetAgentStartup(SESSION));

describe("agent startup", () => {
  it("holds a Claude the host started until its first hook", () => {
    noteAgentStarted(SESSION, "claude", false);
    expect(atStartupScreen(SESSION)).toBe(true);
    expect(agentHeard(SESSION)).toBe(false);
    noteAgentHook(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
    expect(agentHeard(SESSION)).toBe(true);
  });

  it("does not hold a session it only attached to, which posts nothing until its next turn", () => {
    noteAgentStarted(SESSION, "claude", true);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("keeps what it knew when a live session is attached to again", () => {
    noteAgentStarted(SESSION, "claude", false);
    noteAgentStarted(SESSION, "claude", true);
    expect(atStartupScreen(SESSION)).toBe(true);
    noteAgentHook(SESSION);
    noteAgentStarted(SESSION, "claude", true);
    expect(agentHeard(SESSION)).toBe(true);
  });

  it("asks again when the agent is started anew in the same session", () => {
    noteAgentStarted(SESSION, "claude", false);
    noteAgentHook(SESSION);
    noteAgentStarted(SESSION, "claude", false);
    expect(atStartupScreen(SESSION)).toBe(true);
    expect(agentHeard(SESSION)).toBe(false);
  });

  it("does not wait for an agent whose hooks are not installed for every session", () => {
    noteAgentStarted(SESSION, "claude", false);
    noteAgentStarted(SESSION, "codex", false);
    expect(atStartupScreen(SESSION)).toBe(false);
  });
});
