// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { scheduledSpawnOptions, scheduledTurnEndSource, spawnScheduledAgent } from "../../../../server/session/scheduled/scheduled-spawn-options.js";
import type { ScheduledSpawnRequest } from "../../../../server/session/scheduled/scheduled-spawn-options.js";
import { scheduledRunSeed } from "../../../../server/session/scheduled/scheduled-run-seed.js";
import { SEED_ARGV_MAX_BYTES } from "../../../../server/session/session-settings.js";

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

  const spawnersWith = () => ({ spawnClaudePty: vi.fn(), spawnCodexPty: vi.fn(), spawnAntigravityPty: vi.fn(), defaultCwd: "/workspace" });

  function spawnWith(options: ScheduledSpawnRequest | undefined) {
    const spawners = spawnersWith();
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
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(ID, null, null, "/work/alpha", true, {
      initialPrompt: scheduledRunSeed("the prompt", ID),
      attributeBySeed: true,
      neverAsk: true,
    });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
  });

  it("starts codex where claude cells start when no directory is given", () => {
    const spawners = spawnWith({ agent: "codex" });
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(ID, null, null, "/workspace", true, {
      initialPrompt: scheduledRunSeed("the prompt", ID),
      attributeBySeed: true,
      neverAsk: true,
    });
  });

  // Its rollout is attributed by this text (codex-run-seed.ts), so the id must ride along with the message.
  it("types the message with the session's id after it, and attributes the rollout by it", () => {
    const spawners = spawnWith({ agent: "codex" });
    expect(spawners.spawnCodexPty.mock.calls[0]?.[5]).toEqual({ initialPrompt: `the prompt (scheduled run ${ID})`, attributeBySeed: true, neverAsk: true });
  });

  it("starts antigravity with the directory's groups and the message, marked with the session's id, as its first prompt", () => {
    const spawners = spawnWith({ agent: "antigravity", cwd: "/work/alpha", mcpGroups: ["render"] });
    expect(spawners.spawnAntigravityPty).toHaveBeenCalledWith(ID, null, null, "/work/alpha", {
      mcpGroups: ["render"],
      initialPrompt: scheduledRunSeed("the prompt", ID),
    });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
    expect(spawnWith({ agent: "antigravity", mcpGroups: [] }).spawnAntigravityPty.mock.calls[0]?.[3]).toBe("/workspace");
  });

  // A longer seed is sent as a file reference, which agy would report instead of the seed itself.
  it("refuses an antigravity seed longer than an argument carries, and starts one exactly that long", () => {
    const suffix = scheduledRunSeed("", ID).length;
    const fitting = "x".repeat(SEED_ARGV_MAX_BYTES - suffix);
    expect(Buffer.byteLength(scheduledRunSeed(fitting, ID))).toBe(SEED_ARGV_MAX_BYTES);
    const spawners = spawnersWith();
    spawnScheduledAgent(ID, fitting, { agent: "antigravity", mcpGroups: [] }, spawners);
    expect(spawners.spawnAntigravityPty).toHaveBeenCalledTimes(1);
    expect(() => spawnScheduledAgent(ID, `${fitting}x`, { agent: "antigravity", mcpGroups: [] }, spawnersWith())).toThrow(/too long/u);
    expect(() => spawnScheduledAgent(ID, `${fitting.slice(2)}\u00e9`, { agent: "antigravity", mcpGroups: [] }, spawnersWith())).not.toThrow();
    expect(() => spawnScheduledAgent(ID, `${fitting.slice(1)}\u00e9`, { agent: "antigravity", mcpGroups: [] }, spawnersWith())).toThrow(/too long/u);
  });

  // Spawning with no groups would clear agy's MCP file for every session in the directory.
  it("refuses an antigravity run that was not prepared", () => {
    expect(() => spawnWith({ agent: "antigravity", cwd: "/work/alpha" })).toThrow("not prepared");
  });

  it("reports each agent's end from its own source", () => {
    expect(scheduledTurnEndSource({ agent: "antigravity" })).toBe("antigravity-hook");
    expect(scheduledTurnEndSource({ agent: "codex" })).toBe("codex-rollout");
    expect(scheduledTurnEndSource({ agent: "claude" })).toBe("stop-hook");
    expect(scheduledTurnEndSource()).toBe("stop-hook");
  });
});
