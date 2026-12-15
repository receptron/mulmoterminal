// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { prepareScheduledAntigravity, type ScheduledAntigravityDeps } from "../../../../server/session/scheduled/scheduled-antigravity.js";
import { ANTIGRAVITY_HOOK_NAME, ourAntigravityHook } from "../../../../server/agents/antigravity/antigravity-hooks-file.js";

const READY_FILE = { [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() };

function depsWith(overrides: Partial<ScheduledAntigravityDeps> = {}) {
  const order: string[] = [];
  const deps: ScheduledAntigravityDeps = {
    registeredGroups: vi.fn(async () => {
      order.push("groups");
      return ["render" as const];
    }),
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
});
