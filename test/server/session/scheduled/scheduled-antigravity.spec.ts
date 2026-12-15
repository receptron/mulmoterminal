// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import {
  antigravityRunOwnsTurn,
  prepareScheduledAntigravity,
  type ScheduledAntigravityDeps,
} from "../../../../server/session/scheduled/scheduled-antigravity.js";
import { ANTIGRAVITY_HOOK_NAME, ourAntigravityHook } from "../../../../server/agents/antigravity/antigravity-hooks-file.js";

const READY_FILE = { [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() };

function depsWith(overrides: Partial<ScheduledAntigravityDeps> = {}) {
  const order: string[] = [];
  const deps: ScheduledAntigravityDeps = {
    registeredGroups: vi.fn(async () => {
      order.push("groups");
      return ["render" as const];
    }),
    isDirectory: vi.fn(() => true),
    isTrusted: vi.fn(async () => true),
    hooksFileKind: vi.fn(() => "regular" as const),
    syncHooks: vi.fn(() => {
      order.push("sync");
    }),
    readHooks: vi.fn(() => {
      order.push("read");
      return READY_FILE;
    }),
    platform: "darwin",
    ...overrides,
  };
  return { deps, order };
}

describe("prepareScheduledAntigravity", () => {
  it("answers the directory's groups once our hook is in its file, writing the file before reading it", async () => {
    const { deps, order } = depsWith();
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).resolves.toEqual(["render"]);
    expect(order).toEqual(["groups", "sync", "read"]);
    expect(deps.syncHooks).toHaveBeenCalledWith("/work/alpha");
    expect(deps.readHooks).toHaveBeenCalledWith("/work/alpha");
  });

  it("refuses, naming the directory and the reason, when the file does not carry our hook", async () => {
    const { deps } = depsWith({ readHooks: () => null });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow(
      "antigravity run refused in /work/alpha: the hooks file is not a JSON object",
    );
  });

  it("refuses on Windows without writing the file", async () => {
    const { deps } = depsWith({ platform: "win32" });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow(/Windows/u);
    expect(deps.syncHooks).not.toHaveBeenCalled();
  });

  // Spawning with no groups would rewrite agy's shared MCP file for every session in the directory.
  it("refuses when the groups cannot be read, touching nothing", async () => {
    const { deps } = depsWith({ registeredGroups: async () => Promise.reject(new Error("unreadable")) });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow("unreadable");
    expect(deps.syncHooks).not.toHaveBeenCalled();
  });

  // A FIFO named hooks.json would block the server's read; a link is one the writer refuses.
  it("refuses a hooks file that is not a regular file, before anything reads or writes it", async () => {
    const { deps } = depsWith({ hooksFileKind: () => "other" });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow("the hooks file is not a regular file");
    expect(deps.syncHooks).not.toHaveBeenCalled();
    expect(deps.readHooks).not.toHaveBeenCalled();
  });

  it("goes on when the hooks file does not exist yet, writing it", async () => {
    const { deps } = depsWith({ hooksFileKind: () => "absent" });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).resolves.toEqual(["render"]);
    expect(deps.syncHooks).toHaveBeenCalled();
  });

  // The scheduler skips its ticks while a dispatch is pending, so a lookup that never settles (a
  // FIFO named .mcp.json) must not hold every other scheduled task.
  it("refuses when the groups are not read in time, touching nothing", async () => {
    const { deps } = depsWith({ registeredGroups: () => new Promise(() => undefined), timeoutMs: 10 });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow(
      "antigravity run refused in /work/alpha: its MCP groups were not read within 10 ms",
    );
    expect(deps.syncHooks).not.toHaveBeenCalled();
  });

  // Writing the hooks file would recreate a project deleted after the scheduler last scanned it.
  it("refuses a directory that no longer exists, before anything writes into it", async () => {
    const { deps } = depsWith({ isDirectory: () => false });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow("antigravity run refused in /work/alpha: the directory no longer exists");
    expect(deps.syncHooks).not.toHaveBeenCalled();
  });

  // A project removed while trust or the groups were read must not be recreated by the hooks write.
  it("checks the directory after every read it awaits, refusing one removed meanwhile", async () => {
    const present = { now: true };
    const removedDuringTrust = depsWith({
      isDirectory: () => present.now,
      isTrusted: async () => {
        present.now = false;
        return true;
      },
    });
    await expect(prepareScheduledAntigravity("/work/alpha", removedDuringTrust.deps)).rejects.toThrow("the directory no longer exists");
    expect(removedDuringTrust.deps.syncHooks).not.toHaveBeenCalled();
    present.now = true;
    const removedDuringGroups = depsWith({
      isDirectory: () => present.now,
      registeredGroups: async () => {
        present.now = false;
        return [];
      },
    });
    await expect(prepareScheduledAntigravity("/work/alpha", removedDuringGroups.deps)).rejects.toThrow("the directory no longer exists");
    expect(removedDuringGroups.deps.syncHooks).not.toHaveBeenCalled();
  });

  // agy asks whether to trust a directory it has not been told to, and nobody would answer.
  it("refuses a directory agy does not trust yet, before anything writes into it", async () => {
    const { deps } = depsWith({ isTrusted: async () => false });
    await expect(prepareScheduledAntigravity("/work/alpha", deps)).rejects.toThrow(/agy has not been told to trust this directory/u);
    expect(deps.syncHooks).not.toHaveBeenCalled();
  });
});

describe("antigravityRunOwnsTurn", () => {
  const SEED = 'Use the "a" skill: read "/work/A  B/SKILL.md" and follow its instructions. (scheduled run 4078f9a6-4ce0-4906-a544-ca0cf917eb96)';
  const owns = antigravityRunOwnsTurn(SEED);

  it("owns the turn that answered the seed, exactly as sent", () => {
    expect(owns(SEED)).toBe(true);
  });

  // agy takes the prompt as an argument and reports it verbatim, so whitespace is significant: two
  // spaces in a path name a different directory from one.
  it("does not own any other turn, one differing only in whitespace, or one naming no prompt", () => {
    expect(owns(SEED.replace("A  B", "A B"))).toBe(false);
    expect(owns(` ${SEED}`)).toBe(false);
    expect(owns("a later turn someone typed")).toBe(false);
    expect(owns("")).toBe(false);
    expect(owns(undefined)).toBe(false);
  });
});
