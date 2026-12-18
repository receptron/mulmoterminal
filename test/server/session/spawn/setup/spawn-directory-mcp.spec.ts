// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

const wouldReattach = vi.fn<(id: string, persistent: boolean) => boolean>(() => false);
vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptyWouldReattach: wouldReattach,
  ptyWouldReattachAsync: async (id: string, persistent: boolean) => wouldReattach(id, persistent),
}));

const { syncDirectoryMcpForSpawn, syncDirectoryMcpForSpawnAsync } = await import("../../../../../server/session/spawn/setup/spawn-directory-mcp.js");

beforeEach(() => {
  wouldReattach.mockReset();
  wouldReattach.mockReturnValue(false);
});

describe("syncDirectoryMcpForSpawn", () => {
  it("syncs the directory's shared config for a spawn that starts the agent", () => {
    const sync = vi.fn();
    syncDirectoryMcpForSpawn("s", "/d", ["render"], sync);
    expect(sync).toHaveBeenCalledWith("/d", ["render"]);
  });

  it("syncs an empty list, which removes our entries", () => {
    const sync = vi.fn();
    syncDirectoryMcpForSpawn("s", "/d", [], sync);
    expect(sync).toHaveBeenCalledWith("/d", []);
  });

  // null is a lookup that failed: the file is shared, and rewriting it from a guess would remove the
  // entries of the groups the lookup could not see (#4048).
  it("leaves the shared config alone when the groups could not be read", () => {
    const sync = vi.fn();
    syncDirectoryMcpForSpawn("s", "/d", null, sync);
    expect(sync).not.toHaveBeenCalled();
  });

  it("leaves it alone for a reattach", () => {
    wouldReattach.mockReturnValue(true);
    const sync = vi.fn();
    syncDirectoryMcpForSpawn("s", "/d", ["render"], sync);
    expect(sync).not.toHaveBeenCalled();
  });
});

describe("syncDirectoryMcpForSpawnAsync", () => {
  // Cursor loads only servers it has approved, so the spawn must not start before the sync settles.
  it("does not settle before the sync for a spawn that starts the agent", async () => {
    let finish = (): void => {};
    const sync = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    let settled = false;
    const done = syncDirectoryMcpForSpawnAsync("s", "/d", ["render"], sync).then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(sync).toHaveBeenCalledWith("/d", ["render"]);
    expect(settled).toBe(false);
    finish();
    await done;
    expect(settled).toBe(true);
  });

  it("leaves it alone for a reattach", async () => {
    wouldReattach.mockReturnValue(true);
    const sync = vi.fn(async () => {});
    await syncDirectoryMcpForSpawnAsync("s", "/d", ["render"], sync);
    expect(sync).not.toHaveBeenCalled();
  });

  it("leaves the shared config alone when the groups could not be read", async () => {
    const sync = vi.fn(async () => {});
    await syncDirectoryMcpForSpawnAsync("s", "/d", null, sync);
    expect(sync).not.toHaveBeenCalled();
  });
});
