// @vitest-environment node
//
// The reap of a session whose last turn left something running (#4386), through the real lifecycle.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionLifecycle } from "../../../server/session/lifecycle.js";
import { endOrphan } from "../../../server/session/end-orphan.js";
import { forgetJustEnded } from "../../../server/session/just-ended.js";
import { settleAtIdleNudge, watchLeftovers } from "../../../server/session/activity/turn-leftovers.js";
import { activity, activityStateHydrated, ptys } from "../../../server/session/registry.js";

vi.mock("../../../server/infra/process/tmux.js", () => ({
  tmuxKill: vi.fn(() => "ended"),
  tmuxKillSession: vi.fn(() => true),
  tmuxAgentsHeld: vi.fn(),
}));
vi.mock("../../../server/session/pty/pty-kill.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/pty/pty-kill.js")>()),
  killPty: vi.fn(),
}));
vi.mock("../../../server/session/session-settings.js", () => ({ cleanupSessionSettings: vi.fn() }));
vi.mock("../../../server/session/session-reads.js", () => ({ readLatestResponse: vi.fn(() => null), forgetHistoryMemo: vi.fn() }));

const ID = "11111111-2222-4333-8444-666666666666";
const makeDeps = () => ({
  publish: vi.fn(),
  forgetTitle: vi.fn(),
  sessionActivityPublisher: { publish: vi.fn(), forget: vi.fn() },
  workPhaseOf: vi.fn(() => null),
  forgetWorkPhase: vi.fn(),
  forgetTerminalSize: vi.fn(),
  forgetPaneMode: vi.fn(),
});
const fakeEntry = () => ({ term: { kill: vi.fn() }, ws: null, cwd: "/work", tmux: false, agent: "claude" }) as never;

await activityStateHydrated;
afterEach(() => {
  createSessionLifecycle(makeDeps()).cancelReap(ID);
  vi.useRealTimers();
  ptys.delete(ID);
  activity.delete(ID);
  forgetJustEnded(ID);
});

describe("a detached session that left something running", () => {
  // Reaping it would end the server too (#4386).
  it("is not started over a turn that turns out to have left only a server", () => {
    vi.useFakeTimers();
    const lifecycle = createSessionLifecycle(makeDeps());
    ptys.set(ID, fakeEntry());
    lifecycle.setBackground(ID, 1, "Stop");
    lifecycle.setBackground(ID, 0, "Stop", 1);
    lifecycle.setWaiting(ID, true, "Stop");
    lifecycle.setWaiting(ID, false);
    expect(vi.getTimerCount()).toBe(0);
    lifecycle.setBackground(ID, 0, "Stop");
    expect(vi.getTimerCount()).toBe(1);
  });

  const GRACE_MS = 30 * 60_000;
  const dialog = (at: number) => ({ kind: "permission" as const, at, agentId: "a1" });
  const withDialogs = () => {
    vi.useFakeTimers();
    const lifecycle = createSessionLifecycle(makeDeps());
    ptys.set(ID, fakeEntry());
    const setDialogs = (...dialogs: ReturnType<typeof dialog>[]) => {
      const previous = activity.get(ID)?.dialogs ?? [];
      activity.set(ID, { ...activity.get(ID), dialogs });
      lifecycle.noteDialogsMoved(ID, previous);
    };
    const mainStop = () => {
      lifecycle.setBackground(ID, 2, "Stop");
      lifecycle.setWorking(ID, false, "Stop");
    };
    const open = (at: number) => {
      setDialogs(dialog(at));
      lifecycle.raiseDialog(ID);
    };
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    return { mainStop, open, answer: () => setDialogs() };
  };

  it.each(["before", "after"])("does not end a build once a subagent's dialog that opened %s the main agent's Stop is answered", (when) => {
    const { mainStop, open, answer } = withDialogs();
    if (when === "after") mainStop();
    open(1);
    if (when === "before") mainStop();
    expect(vi.getTimerCount()).toBe(1);
    answer();
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
  });

  it("gives a second dialog the whole grace", () => {
    const { mainStop, open, answer } = withDialogs();
    mainStop();
    open(1);
    vi.advanceTimersByTime(GRACE_MS - 60_000);
    answer();
    open(2);
    vi.advanceTimersByTime(GRACE_MS - 60_000);
    expect(ptys.has(ID)).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it("ends one whose dialog nobody answers, after the long grace", () => {
    vi.useFakeTimers();
    const lifecycle = createSessionLifecycle(makeDeps());
    ptys.set(ID, fakeEntry());
    activity.set(ID, { waiting: true, event: "Stop", background: 1, dialogs: [{ kind: "permission", at: 1, agentId: "a1" }] });
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(31 * 60_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it.each([
    ["reaped", true],
    ["reaped", false],
    ["ended as an orphan", false],
  ])("leaves nothing to say of what a session had running: %s (with a terminal here: %s)", async (how, hasTerminal) => {
    const lifecycle = createSessionLifecycle(makeDeps());
    const push = vi.fn();
    if (hasTerminal) ptys.set(ID, fakeEntry());
    const look = async () => ({ servers: 1, work: 0, unknown: 0 });
    lifecycle.setBackground(ID, 1, "Stop");
    const watched = watchLeftovers({ ...lifecycle, look }, ID, { tasks: { shells: ["b1"], others: 0 }, push });
    if (how === "reaped") lifecycle.reap(ID);
    else endOrphan(ID);
    await watched;
    // An idle nudge that was on its way as it ended.
    await settleAtIdleNudge(lifecycle, ID, push);
    expect(push).not.toHaveBeenCalled();
    expect(activity.get(ID)?.waiting).not.toBe(true);
  });
});
