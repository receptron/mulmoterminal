// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Every cwd is its own worktree, so the coalescers share nothing and only the cap holds git back.
interface GitState {
  inFlight: number;
  most: number;
  calls: number;
  failures: number;
  hold: Promise<void> | null;
}
const state: GitState = { inFlight: 0, most: 0, calls: 0, failures: 0, hold: null };
vi.mock("../../../server/git/worktrees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../server/git/worktrees.js")>();
  return {
    ...actual,
    gitTopLevel: async (cwd: string) => cwd,
    git: async () => {
      state.calls += 1;
      state.inFlight += 1;
      state.most = Math.max(state.most, state.inFlight);
      if (state.hold) await state.hold;
      state.inFlight -= 1;
      if (state.failures > 0) {
        state.failures -= 1;
        throw new Error("spawn failed");
      }
      return { ok: true, stdout: "# branch.oid abc\n# branch.head main\n", code: 0 };
    },
  };
});

const { gitStatus, MAX_CONCURRENT_STATUS_GIT } = await import("../../../server/git/git-status.js");

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
};
function holdGit(): () => void {
  const release = { open: (): void => undefined };
  state.hold = new Promise<void>((resolve) => (release.open = resolve));
  return () => {
    state.hold = null;
    release.open();
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  Object.assign(state, { inFlight: 0, most: 0, calls: 0, failures: 0, hold: null });
});
afterEach(() => vi.useRealTimers());

describe("gitStatus across many worktrees", () => {
  it("runs at most the cap of git processes at once, and answers every one", async () => {
    const release = holdGit();
    const reads = Array.from({ length: 10 }, (_unused, n) => gitStatus(`/cap/a${n}`));
    await settle();
    expect(state.inFlight).toBe(MAX_CONCURRENT_STATUS_GIT);
    release();
    const answers = await Promise.all(reads);
    expect(answers.every((answer) => answer.repo && answer.branch === "main")).toBe(true);
    expect(state.most).toBe(MAX_CONCURRENT_STATUS_GIT);
    expect(state.calls).toBe(10);
  });

  // The time spent waiting for a slot counts as the read's: a machine that is behind gets the
  // slow-read reuse, rather than every queued cwd reading again on its next poll.
  it("counts the wait for a slot toward the read's time", async () => {
    const release = holdGit();
    const reads = ["b0", "b1", "b2", "queued"].map((name) => gitStatus(`/cap/${name}`));
    await settle();
    vi.setSystemTime(Date.now() + 1500);
    release();
    await Promise.all(reads);
    const calls = state.calls;

    await gitStatus("/cap/queued");
    expect(state.calls).toBe(calls);
    await gitStatus("/cap/alone");
    await gitStatus("/cap/alone");
    expect(state.calls).toBe(calls + 2);
  });

  it("frees the slot of a read whose git throws", async () => {
    state.failures = MAX_CONCURRENT_STATUS_GIT + 1;
    const failed = await Promise.allSettled(Array.from({ length: MAX_CONCURRENT_STATUS_GIT + 1 }, (_unused, n) => gitStatus(`/cap/c${n}`)));
    expect(failed.every((outcome) => outcome.status === "rejected")).toBe(true);
    expect((await gitStatus("/cap/after")).branch).toBe("main");
  });
});
