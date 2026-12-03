// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { REUSE_FACTOR } from "../../../server/git/status-backoff.js";

// A read that takes `readMs` of the machine's time: the mocked git moves the clock on, as a slow
// process start would.
const state = { readMs: 0, calls: 0 };
vi.mock("../../../server/git/worktrees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../server/git/worktrees.js")>();
  return {
    ...actual,
    gitTopLevel: async () => "/repo",
    git: async () => {
      state.calls += 1;
      vi.setSystemTime(Date.now() + state.readMs);
      return { ok: true, stdout: `# branch.oid abc\n# branch.head main\n${"? f\n".repeat(state.calls)}`, code: 0 };
    },
  };
});

const { gitStatus } = await import("../../../server/git/git-status.js");

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  state.calls = 0;
});
afterEach(() => vi.useRealTimers());

describe("gitStatus after a slow read", () => {
  it("serves the slow answer again inside its window, reads again after it, and never for a forced read", async () => {
    state.readMs = 2000;
    const first = await gitStatus("/repo/slow");
    expect(state.calls).toBe(1);

    vi.setSystemTime(Date.now() + 1000);
    expect(await gitStatus("/repo/slow")).toBe(first);
    expect(state.calls).toBe(1);

    expect((await gitStatus("/repo/slow", { fresh: true })).dirty).toBe(2);
    expect(state.calls).toBe(2);

    vi.setSystemTime(Date.now() + 2000 * REUSE_FACTOR);
    await gitStatus("/repo/slow");
    expect(state.calls).toBe(3);
  });

  it("reads anew every time when reads are quick", async () => {
    state.readMs = 10;
    await gitStatus("/repo/quick");
    await gitStatus("/repo/quick");
    expect(state.calls).toBe(2);
  });
});
