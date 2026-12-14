// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { scheduledSpawnOptions, spawnScheduledAgent } from "../../../../server/session/scheduled/scheduled-spawn-options.js";
import type { ScheduledSpawnRequest } from "../../../../server/session/scheduled/scheduled-spawn-options.js";
import { codexRunSeed, expectedCodexFirstPrompt, forgetCodexFirstPrompt } from "../../../../server/session/activity/codex-run-ownership.js";

describe("scheduledSpawnOptions", () => {
  it("starts in the given directory, a project's skill's", () => {
    expect(scheduledSpawnOptions("/news", { cwd: "/work/alpha" })).toEqual({ initialPrompt: "/news", cwd: "/work/alpha" });
  });

  it("names no directory when none is given, so the chat starts where claude cells do", () => {
    expect(scheduledSpawnOptions("/news")).toEqual({ initialPrompt: "/news" });
    expect(scheduledSpawnOptions("/news", {})).toEqual({ initialPrompt: "/news" });
    expect(scheduledSpawnOptions("/news", { cwd: undefined })).toEqual({ initialPrompt: "/news" });
    expect("cwd" in scheduledSpawnOptions("/news", { cwd: undefined })).toBe(false);
  });
});

describe("spawnScheduledAgent", () => {
  const ID = "11111111-2222-4333-8444-555555555555";

  afterEach(() => forgetCodexFirstPrompt(ID));

  function spawnWith(options: ScheduledSpawnRequest | undefined) {
    const spawners = { spawnClaudePty: vi.fn(), spawnCodexPty: vi.fn(), defaultCwd: "/workspace" };
    spawnScheduledAgent(ID, "the prompt", options, spawners);
    return spawners;
  }

  it("starts claude when no agent is asked for, or claude is", () => {
    [undefined, {}, { agent: "claude" as const }, { agent: "claude" as const, cwd: "/work/alpha" }].forEach((options) => {
      const spawners = spawnWith(options);
      expect(spawners.spawnClaudePty).toHaveBeenCalledWith(ID, null, null, scheduledSpawnOptions("the prompt", options));
      expect(spawners.spawnCodexPty).not.toHaveBeenCalled();
    });
  });

  it("starts codex in the given directory, with the whole GUI MCP and the message as its first prompt", () => {
    const spawners = spawnWith({ agent: "codex", cwd: "/work/alpha" });
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(ID, null, null, "/work/alpha", true, { initialPrompt: codexRunSeed("the prompt", ID) });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
  });

  it("starts codex where claude cells start when no directory is given", () => {
    const spawners = spawnWith({ agent: "codex" });
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(ID, null, null, "/workspace", true, { initialPrompt: codexRunSeed("the prompt", ID) });
  });

  it("types the message with the session's id after it", () => {
    const spawners = spawnWith({ agent: "codex" });
    expect(spawners.spawnCodexPty.mock.calls[0]?.[5]).toEqual({ initialPrompt: `the prompt (scheduled run ${ID})` });
  });

  // Its turn end is recorded only from a rollout that starts with this prompt (codex-run-ownership.ts).
  it("expects a codex run's prompt, and not a claude run's", () => {
    spawnWith({ agent: "claude" });
    expect(expectedCodexFirstPrompt(ID)).toBeUndefined();
    spawnWith({ agent: "codex" });
    expect(expectedCodexFirstPrompt(ID)).toBe(codexRunSeed("the prompt", ID));
  });

  it("expects nothing when the codex spawn throws", () => {
    const spawners = {
      spawnClaudePty: vi.fn(),
      spawnCodexPty: vi.fn(() => {
        throw new Error("no codex");
      }),
      defaultCwd: "/workspace",
    };
    expect(() => spawnScheduledAgent(ID, "the prompt", { agent: "codex" }, spawners)).toThrow("no codex");
    expect(expectedCodexFirstPrompt(ID)).toBeUndefined();
  });
});
