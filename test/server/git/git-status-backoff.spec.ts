// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { REUSE_FACTOR } from "../../../server/git/status-backoff.js";

// A read that takes `readMs` of the machine's time: the mocked git moves the clock on, as a slow
// process start would.
const state: { readMs: number; calls: number; hold: Promise<void> | null } = { readMs: 0, calls: 0, hold: null };
vi.mock("../../../server/git/worktrees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../server/git/worktrees.js")>();
  return {
    ...actual,
    gitTopLevel: async () => "/repo",
    git: async () => {
      state.calls += 1;
      const call = state.calls;
      const held = state.hold;
      if (held) await held;
      vi.setSystemTime(Date.now() + state.readMs);
      return { ok: true, stdout: `# branch.oid abc\n# branch.head main\n${"? f\n".repeat(call)}`, code: 0 };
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

  // A poll that started before a turn ended, finishing after the forced read that followed it, must
  // not become the answer served for the window (Codex on #3812).
  it("does not let an older read that finishes late replace a forced read's answer", async () => {
    state.readMs = 2000;
    const release: { open: () => void } = { open: () => undefined };
    state.hold = new Promise<void>((resolve) => (release.open = resolve));
    const before = gitStatus("/repo/race");
    // Until the older read is inside git, held there.
    for (let turn = 0; turn < 50 && state.calls === 0; turn++) await Promise.resolve();
    expect(state.calls).toBe(1);
    state.hold = null;
    const forced = await gitStatus("/repo/race", { fresh: true });
    release.open();
    await before;
    expect(await gitStatus("/repo/race")).toBe(forced);
  });

  // A caller that joins a slow read near its end must not record the read as quick (Codex round 2).
  it("keeps a slow read's own duration for a caller that joined it late", async () => {
    state.readMs = 0;
    const release: { open: () => void } = { open: () => undefined };
    state.hold = new Promise<void>((resolve) => (release.open = resolve));
    const first = gitStatus("/repo/joined");
    for (let turn = 0; turn < 50 && state.calls === 0; turn++) await Promise.resolve();
    vi.setSystemTime(Date.now() + 1900);
    const joined = gitStatus("/repo/joined");
    // Let it reach the shared read, past its own top-level lookup, before the read ends.
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    release.open();
    state.hold = null;
    const [one, two] = await Promise.all([first, joined]);
    expect(two).toBe(one);
    vi.setSystemTime(Date.now() + 1000);
    await gitStatus("/repo/joined");
    expect(state.calls).toBe(1);
  });
});
