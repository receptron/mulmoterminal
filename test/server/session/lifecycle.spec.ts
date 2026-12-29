// @vitest-environment node
//
// The stateful half of session teardown: it holds timers and calls things in an order that
// matters. The DECISIONS it consults (reapDecisionFor, shouldForgetActivity, nextActivity)
// have their own specs; what is exercised here is the orchestration that used to be
// unreachable without booting the server.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createSessionLifecycle, holdsWidthNow } from "../../../server/session/lifecycle.js";
import { noteFinishedTurn } from "../../../server/session/activity/finished-while-down.js";
import { buildActivitySnapshot, parseActivityState } from "../../../server/session/activity/activity-state.js";
import { noteRestoredWorking, noteTurnHeard, restoredWorkingAt } from "../../../server/session/activity/restored-working.js";
import { watchLeftovers } from "../../../server/session/activity/turn-leftovers.js";
import type { OpenDialog } from "../../../server/session/activity/open-dialogs.js";
import type { WorkPhase } from "../../../server/session/activity/workPhase.js";
import {
  antigravityConfirmedConversations,
  antigravityUncheckedSurvivors,
  activity,
  lastHookEvent,
  permissionAsks,
  aiTitles,
  activityStateHydrated,
  hiddenSessions,
  knownSessions,
  lastPrompts,
  lastResponses,
  launchChoices,
  pinSession,
  ptys,
  unpinSession,
} from "../../../server/session/registry.js";
import { clearedTranscripts, forgetClearedTranscript, markTranscriptCleared } from "../../../server/session/transcript/cleared-transcripts.js";
import { noteBox, textLeftInBox } from "../../../server/session/left-in-box.js";
import { keepForWork } from "../../../server/session/kept-for-work.js";
import { agentHereIn } from "../../../server/session/alone-in-dir.js";
import { heldSessions } from "../../../server/session/agents-at-work.js";
import { endingAgents } from "../../../server/session/pty/ending-ptys.js";
import { killPty } from "../../../server/session/pty/pty-kill.js";
import { tmuxAgentsHeld, tmuxKill } from "../../../server/infra/process/tmux.js";

vi.mock("../../../server/infra/process/tmux.js", () => ({ tmuxKill: vi.fn(() => "ended"), tmuxAgentsHeld: vi.fn() }));
vi.mock("../../../server/session/pty/pty-kill.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/pty/pty-kill.js")>()),
  killPty: vi.fn(),
}));
vi.mock("../../../server/session/session-settings.js", () => ({ cleanupSessionSettings: vi.fn() }));
// The reply the roster shows is re-read from the transcript at the end of a turn; the tests
// stand in for that file so the refresh can be observed without writing one.
vi.mock("../../../server/session/session-reads.js", () => ({
  // Keyed by transcript id, so a read of the wrong file is visible.
  readLatestResponse: vi.fn((id: string) => (id === "22222222-3333-4444-8555-666666666666" ? "the successor's reply" : "the reply on disk")),
  // Reap drops the resumed prompt-history scan too (#1750); mocked because this spec has no fs.
  forgetHistoryMemo: vi.fn(),
}));

const ID = "11111111-2222-4333-8444-555555555555";
// Not one that another case has left ending.
const SURVIVOR = "99999999-2222-4333-8444-555555555555";

const makeDeps = (workPhase: WorkPhase | null = null) => ({
  publish: vi.fn(),
  forgetTitle: vi.fn(),
  sessionActivityPublisher: { publish: vi.fn(), forget: vi.fn() },
  workPhaseOf: vi.fn(() => workPhase),
  forgetWorkPhase: vi.fn(),
  forgetTerminalSize: vi.fn(),
  forgetPaneMode: vi.fn(),
});

// A pty entry with just the fields the lifecycle reads.
const fakeEntry = (over: Record<string, unknown> = {}) => ({ term: { kill: vi.fn() }, ws: null, cwd: "/work", tmux: false, agent: "claude", ...over }) as never;

const clearRegistry = () => {
  for (const map of [ptys, activity, lastHookEvent, permissionAsks, knownSessions, lastPrompts, lastResponses, aiTitles, launchChoices]) map.clear();
  hiddenSessions.clear();
  clearedTranscripts.clear();
};

await activityStateHydrated;
beforeEach(clearRegistry);
afterEach(() => {
  vi.useRealTimers();
  clearRegistry();
});

describe("reap", () => {
  it("removes every trace of the session", () => {
    const deps = makeDeps();
    ptys.set(ID, fakeEntry());
    knownSessions.set(ID, { createdAt: 1, title: "t" });
    lastPrompts.set(ID, "p");
    lastResponses.set(ID, "r");
    launchChoices.set(ID, { provider: "openrouter", model: "m" });
    permissionAsks.set(ID, { toolName: "Bash", toolInput: { command: "touch x" } });
    antigravityConfirmedConversations.set(ID, "11723809-6245-4649-a089-d243228ab19b");
    antigravityUncheckedSurvivors.add(ID);

    createSessionLifecycle(deps).reap(ID);
    expect(permissionAsks.has(ID)).toBe(false);
    expect(antigravityConfirmedConversations.has(ID)).toBe(false);
    expect(antigravityUncheckedSurvivors.has(ID)).toBe(false);

    // A leak here is a session that lingers in the sidebar, or a provider token's settings
    // file left on disk.
    expect([ptys.has(ID), knownSessions.has(ID), lastPrompts.has(ID), lastResponses.has(ID), launchChoices.has(ID)]).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(deps.forgetTitle).toHaveBeenCalledWith(ID);
    expect(deps.sessionActivityPublisher.forget).toHaveBeenCalledWith(ID);
    // A socket close only pauses the tmux size bookkeeping (a detached session can reattach);
    // teardown is the one place that frees it, or it grows for the server's whole life (#957).
    expect(deps.forgetTerminalSize).toHaveBeenCalledWith(ID);
    expect(deps.forgetPaneMode).toHaveBeenCalledWith(ID);
  });

  it("kills the pty and tells subscribers the session closed", () => {
    const deps = makeDeps();
    const entry = fakeEntry();
    ptys.set(ID, entry);
    createSessionLifecycle(deps).reap(ID);
    expect(killPty).toHaveBeenCalledWith((entry as { term: unknown }).term, { label: `session ${ID}` });
    expect(deps.publish).toHaveBeenCalledWith("sessions", expect.objectContaining({ id: ID, working: false, event: "closed" }));
  });

  // A direct pty runs the program itself, so it goes through the escalating kill (#2401). A tmux
  // pty is only the client: the pane is ended by kill-session, and escalating would target the
  // client rather than the program.
  it("escalates a direct pty's kill, and leaves a tmux session to kill-session", () => {
    vi.mocked(killPty).mockClear();
    const direct = fakeEntry({ tmux: false });
    ptys.set(ID, direct);
    expect(createSessionLifecycle(makeDeps()).reap(ID)).toBe(true);
    expect(killPty).toHaveBeenCalledTimes(1);
    expect((direct as { term: { kill: ReturnType<typeof vi.fn> } }).term.kill).not.toHaveBeenCalled();
    // It is in its directory until it has ended.
    expect(endingAgents().at(-1)).toEqual([ID, expect.objectContaining({ cwd: "/work", term: (direct as { term: unknown }).term })]);

    vi.mocked(killPty).mockClear();
    const underTmux = fakeEntry({ tmux: true });
    ptys.set(ID, underTmux);
    vi.mocked(tmuxKill).mockReturnValueOnce("unknown");
    expect(createSessionLifecycle(makeDeps()).reap(ID)).toBe(false);
    expect(killPty).not.toHaveBeenCalled();
    expect((underTmux as { term: { kill: ReturnType<typeof vi.fn> } }).term.kill).toHaveBeenCalledTimes(1);
    expect(tmuxKill).toHaveBeenCalledWith(ID);
    // There is nothing here to end any more.
    expect(createSessionLifecycle(makeDeps()).reap(ID)).toBe(false);
  });

  it.each<[string, string[] | null, boolean]>([
    ["says that it does not hold it", [], false],
    ["says that it still holds it", [SURVIVOR], true],
    ["still does not answer", null, true],
  ])("knows where the agent of a session is that tmux may not have ended, until it %s", async (_what, held, isThere) => {
    const cwd = `/survivor/${held}`;
    ptys.set(SURVIVOR, fakeEntry({ tmux: true, cwd }));
    vi.mocked(tmuxKill).mockReturnValueOnce("unknown");
    createSessionLifecycle(makeDeps()).reap(SURVIVOR);
    expect(agentHereIn(cwd)).toBe(SURVIVOR);
    vi.mocked(tmuxAgentsHeld).mockResolvedValueOnce(held);
    await heldSessions.look();
    expect(agentHereIn(cwd)).toBe(isThere ? SURVIVOR : undefined);
  });

  it("knows of no agent in a session that tmux says it does not hold", () => {
    ptys.set(ID, fakeEntry({ tmux: true, cwd: "/gone" }));
    vi.mocked(tmuxKill).mockReturnValueOnce("absent");
    expect(createSessionLifecycle(makeDeps()).reap(ID)).toBe(false);
    expect(agentHereIn("/gone")).toBeUndefined();
  });

  // Restart is reap then spawn, and the spawn reads the mark to resume the conversation the cell
  // moved to. Dropping it here sent the restart back to the conversation the user ended (#3325).
  it("keeps the transcript marked as cleared", () => {
    ptys.set(ID, fakeEntry());
    clearedTranscripts.add(ID);
    createSessionLifecycle(makeDeps()).reap(ID);
    expect(clearedTranscripts.has(ID)).toBe(true);
  });

  it("keeps the record of an unseen session, but not the dialog that went with its process", () => {
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: false, waiting: true, event: "Notification", at: 1, dialogs: [{ kind: "permission", at: 1 }] });
    createSessionLifecycle(makeDeps()).reap(ID);
    expect(activity.get(ID)).toEqual({ working: false, waiting: true, event: "Notification", at: 1 });
  });

  it("does nothing for a session that was already reaped", () => {
    const deps = makeDeps();
    createSessionLifecycle(deps).reap(ID);
    expect(deps.publish).not.toHaveBeenCalled();
  });

  // The bold-until-viewed behaviour: a finished background session keeps its activity record
  // so it stays flagged for the user, while an idle one is dropped to bound the map.
  it("keeps a waiting session's activity record but drops an idle one's", () => {
    const deps = makeDeps();
    const lifecycle = createSessionLifecycle(deps);

    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: false, waiting: true, event: "Notification", at: 1 });
    lifecycle.reap(ID);
    expect(activity.has(ID)).toBe(true);

    activity.set(ID, { working: false, waiting: false, event: "Stop", at: 1 });
    ptys.set(ID, fakeEntry());
    lifecycle.reap(ID);
    expect(activity.has(ID)).toBe(false);
  });
});

it.each([
  ["forgets", "a program it ran itself", false, false],
  ["forgets", "a tmux session that was ended", true, true],
  ["keeps", "a tmux session that may have survived", true, false],
])("%s text that was left in the input box of %s", (what, _whose, tmux, ended) => {
  vi.mocked(tmuxKill).mockReturnValueOnce(ended ? "ended" : "unknown");
  ptys.set(ID, fakeEntry({ tmux }));
  noteBox(ID, true);
  createSessionLifecycle(makeDeps()).reap(ID);
  expect(textLeftInBox(ID)).toBe(what === "keeps");
  noteBox(ID, false);
  vi.mocked(tmuxKill).mockReset();
});

describe("setWorking / setWaiting", () => {
  // #3413: the newest hook event is kept where hooks come in; a flag set from anywhere else — the
  // user marking a cell unread, a cell being viewed — must not move it, and reap forgets it.
  it("leaves the newest hook event alone, and forgets it on reap", () => {
    const lifecycle = createSessionLifecycle(makeDeps());
    lastHookEvent.set(ID, "Notification");
    lifecycle.setWaiting(ID, true, "MarkedUnread");
    lifecycle.setWaiting(ID, false);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    expect(lastHookEvent.get(ID)).toBe("Notification");
    ptys.set(ID, fakeEntry());
    lifecycle.reap(ID);
    expect(lastHookEvent.has(ID)).toBe(false);
  });

  // A width held back during the turn (#2943) is released when the hold ends, and only then.
  it("reports the end of the width hold once, when a turn ends", () => {
    const onWidthHoldEnded = vi.fn();
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded });
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, false);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    lifecycle.setWorking(ID, true, "PreToolUse");
    expect(onWidthHoldEnded).not.toHaveBeenCalled();
    lifecycle.setWorking(ID, false, "Stop");
    expect(onWidthHoldEnded).toHaveBeenCalledExactlyOnceWith(ID);
    lifecycle.setWorking(ID, false, "Stop");
    expect(onWidthHoldEnded).toHaveBeenCalledTimes(1);
  });

  // A finished turn left unread keeps `waiting` set into the next turn under another label: that is
  // not a dialog, and the width stays held.
  it("keeps holding while an unread mark, not a dialog, sets waiting mid-turn", () => {
    const onWidthHoldEnded = vi.fn();
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded });
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    lifecycle.setWaiting(ID, true, "Stop");
    expect(onWidthHoldEnded).not.toHaveBeenCalled();
  });

  const OPEN = [{ kind: "permission", at: 1 }] as const;
  const withDialogs = (dialogs: readonly OpenDialog[]): void => void activity.set(ID, { ...activity.get(ID), dialogs });

  // #3895: in a viewed cell a dialog raises no `waiting`, so only the record says it opened.
  it("reports the end of the width hold when a dialog opens, and resumes it after the answer", () => {
    const onWidthHoldEnded = vi.fn();
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded });
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    withDialogs(OPEN);
    lifecycle.noteDialogsMoved(ID, []);
    expect(onWidthHoldEnded).toHaveBeenCalledExactlyOnceWith(ID);
    lifecycle.setWaiting(ID, true, "PreToolUse");
    expect(holdsWidthNow(ID)).toBe(false);
    withDialogs([]);
    lifecycle.noteDialogsMoved(ID, OPEN);
    expect(holdsWidthNow(ID)).toBe(true);
    expect(onWidthHoldEnded).toHaveBeenCalledTimes(1);
    lifecycle.setWorking(ID, false, "Stop");
    expect(onWidthHoldEnded).toHaveBeenCalledTimes(2);
  });

  // The cell viewed after the dialog was raised: clearing `waiting` must not start the hold again.
  it("keeps the hold ended while a raised dialog is viewed, and does not report it twice", () => {
    const onWidthHoldEnded = vi.fn();
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded });
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    withDialogs(OPEN);
    lifecycle.noteDialogsMoved(ID, []);
    lifecycle.raiseDialog(ID);
    lifecycle.setWaiting(ID, false);
    lifecycle.setWorking(ID, false, "Stop");
    expect(onWidthHoldEnded).toHaveBeenCalledExactlyOnceWith(ID);
  });

  // Covered or off screen, a cell keeps the dialog's label until the turn ends, though it was answered.
  it("holds again after the answer in a cell that was marked as waiting", () => {
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded: vi.fn() });
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    withDialogs(OPEN);
    lifecycle.raiseDialog(ID);
    expect(holdsWidthNow(ID)).toBe(false);
    withDialogs([]);
    expect(activity.get(ID)).toMatchObject({ waiting: true, event: "Notification" });
    expect(holdsWidthNow(ID)).toBe(true);
  });

  it("does not report a hold ending when a dialog opens outside a turn, or beside another", () => {
    const onWidthHoldEnded = vi.fn();
    const lifecycle = createSessionLifecycle({ ...makeDeps(), onWidthHoldEnded });
    ptys.set(ID, fakeEntry({ ws: {} }));
    withDialogs(OPEN);
    lifecycle.noteDialogsMoved(ID, []);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    withDialogs([...OPEN, { kind: "form", at: 2 }]);
    lifecycle.noteDialogsMoved(ID, OPEN);
    expect(onWidthHoldEnded).not.toHaveBeenCalled();
  });

  it("still publishes the end of a turn when acting on it throws", () => {
    const deps = {
      ...makeDeps(),
      onWidthHoldEnded: vi.fn(() => {
        throw new Error("pty exited");
      }),
    };
    const lifecycle = createSessionLifecycle(deps);
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    deps.publish.mockClear();
    expect(() => lifecycle.setWorking(ID, false, "Stop")).not.toThrow();
    expect(activity.get(ID)?.working).toBe(false);
    expect(deps.publish).toHaveBeenCalled();
  });

  it("says nothing of a prompt it does not know when it corrects a turn that ended unheard, and gives the one it knows", () => {
    const deps = makeDeps();
    const correct = () => {
      activity.set(ID, { working: true });
      createSessionLifecycle(deps).setWorking(ID, false, "EndedWhileDown");
      return JSON.parse(JSON.stringify(deps.publish.mock.lastCall?.[1]));
    };
    expect(correct()).not.toHaveProperty("lastPrompt");
    lastPrompts.set(ID, "tidy the shelves");
    expect(correct()).toMatchObject({ working: false, lastPrompt: "tidy the shelves" });
  });

  it("publishes a row when the flag actually changes", () => {
    const deps = makeDeps();
    ptys.set(ID, fakeEntry({ ws: {} }));
    createSessionLifecycle(deps).setWorking(ID, true, "UserPromptSubmit");
    expect(activity.get(ID)?.working).toBe(true);
    expect(deps.publish).toHaveBeenCalled();
  });

  // Every hook fires these; publishing an unchanged row would flood the socket.
  it("stays silent when the flag is unchanged", () => {
    const deps = makeDeps();
    const lifecycle = createSessionLifecycle(deps);
    ptys.set(ID, fakeEntry({ ws: {} }));
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    deps.publish.mockClear();
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    expect(deps.publish).not.toHaveBeenCalled();
  });

  // The phone renders the same status vocabulary as the cockpit roster, which needs the event
  // (blocked vs done) and the live work phase (planning vs editing) alongside the flags (#727).
  it("mirrors the flags, the event and the work phase to the phone", () => {
    const deps = makeDeps("implementing");
    ptys.set(ID, fakeEntry({ ws: {} }));
    createSessionLifecycle(deps).setWaiting(ID, true, "Notification");
    expect(deps.sessionActivityPublisher.publish).toHaveBeenCalledWith(ID, {
      working: false,
      waiting: true,
      event: "Notification",
      workPhase: "implementing",
      background: 0,
    });
  });

  it("mirrors the background count to the phone", () => {
    const deps = makeDeps();
    ptys.set(ID, fakeEntry({ ws: {} }));
    createSessionLifecycle(deps).setBackground(ID, 2, "Stop");
    expect(deps.sessionActivityPublisher.publish).toHaveBeenLastCalledWith(ID, expect.objectContaining({ background: 2 }));
  });

  // An unread finished turn leaves `waiting` set into the next turn; a dialog there must still be
  // recorded and published, where setWaiting(true) would be a no-op.
  it("publishes a dialog raised over an unread mark, and only once", () => {
    const deps = makeDeps();
    const lifecycle = createSessionLifecycle(deps);
    ptys.set(ID, fakeEntry({ ws: {} }));
    activity.set(ID, { working: true, waiting: true, event: "UserPromptSubmit", at: 1 });
    lifecycle.setWaiting(ID, true, "Notification");
    expect(deps.publish).not.toHaveBeenCalled();
    lifecycle.raiseDialog(ID);
    expect(activity.get(ID)).toMatchObject({ working: true, waiting: true, event: "Notification" });
    expect(deps.publish).toHaveBeenCalledTimes(1);
    lifecycle.raiseDialog(ID);
    expect(deps.publish).toHaveBeenCalledTimes(1);
  });
});

// The end of a turn is when the roster's copy of the reply is refreshed from the transcript —
// and, after a /clear, the moment the pre-clear reply used to come back (#1085). The rule itself
// is shouldRefreshReply's; what is pinned here is that the lifecycle actually asks it about THIS
// session, since passing a constant would read as working right up to the clear.
describe("publishActivity's reply refresh", () => {
  const endATurn = (agent = "claude") => {
    ptys.set(ID, fakeEntry({ ws: {}, agent }));
    createSessionLifecycle(makeDeps()).setWaiting(ID, true, "Stop");
  };

  it("re-reads the transcript when a turn ends", () => {
    endATurn();
    expect(lastResponses.get(ID)).toBe("the reply on disk");
  });

  // The entry's agent, not a constant: codex ends turns with `waiting` too, and the read would be
  // of a claude transcript that is not its conversation (#2124).
  it("does not read claude's transcript for another agent's session", () => {
    lastResponses.delete(ID);
    endATurn("codex");
    expect(lastResponses.has(ID)).toBe(false);
  });

  // The cell is in the successor's conversation, so that is the reply to show (#3347).
  it("re-reads a moved session's reply from the successor's transcript", async () => {
    await markTranscriptCleared(ID, undefined, "22222222-3333-4444-8555-666666666666");
    try {
      endATurn();
      expect(lastResponses.get(ID)).toBe("the successor's reply");
    } finally {
      await forgetClearedTranscript(ID, "/nonexistent-marks-dir");
    }
  });

  it("leaves a cleared session's blank reply alone", () => {
    lastResponses.set(ID, ""); // what /clear writes
    clearedTranscripts.add(ID);
    endATurn();
    expect(lastResponses.get(ID)).toBe("");
  });
});

describe("the reap timer", () => {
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

  it.each([true, false])("leaves nothing to say of what an ended session had running (with a terminal here: %s)", async (hasTerminal) => {
    const lifecycle = createSessionLifecycle(makeDeps());
    const push = vi.fn();
    if (hasTerminal) ptys.set(ID, fakeEntry());
    const look = async () => ({ servers: 1, work: 0, unknown: 0 });
    lifecycle.setBackground(ID, 1, "Stop");
    const watched = watchLeftovers({ ...lifecycle, look }, ID, { tasks: { shells: ["b1"], others: 0 }, push });
    lifecycle.reap(ID);
    await watched;
    expect(push).not.toHaveBeenCalled();
    expect(activity.get(ID)?.waiting).not.toBe(true);
  });

  // A session the user is looking at must never be reaped out from under them.
  // Two independent guards protect an attached session: arming skips it, and the timer
  // re-checks when it fires. Asserting only "the session survived" cannot tell them apart —
  // removing either one alone still leaves it alive. So this asserts the arming guard
  // directly, by observing that no timer was created at all.
  it("does not arm anything while a client is attached", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    ptys.set(ID, fakeEntry({ ws: {} }));
    activity.set(ID, { working: false, waiting: false, event: "Stop", at: 1 });
    createSessionLifecycle(deps).armReapForDetached(ID);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
  });

  // "Clearly working — don't close it."
  it("keeps a detached session that is still working", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: true, waiting: false, event: "UserPromptSubmit", at: 1 });
    createSessionLifecycle(deps).armReapForDetached(ID);
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
  });

  it("reaps a detached idle session after the short grace", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    ptys.set(ID, fakeEntry());
    createSessionLifecycle(deps).armReapForDetached(ID);
    vi.advanceTimersByTime(29_000);
    expect(ptys.has(ID)).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it("keeps a detached session whose next turn starts within the grace", () => {
    vi.useFakeTimers();
    const lifecycle = createSessionLifecycle(makeDeps());
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: true, at: 1 });
    lifecycle.setWorking(ID, false, "Stop");
    vi.advanceTimersByTime(20_000);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
  });

  it("no longer takes a session's working for a restored one once it moved, or the session is gone", () => {
    const lifecycle = createSessionLifecycle(makeDeps());
    const restore = () => noteRestoredWorking([{ id: ID, working: true, at: 1 }]);
    restore();
    lifecycle.setWaiting(ID, true, "Notification");
    expect(restoredWorkingAt(ID)).toBe(1);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    expect(restoredWorkingAt(ID)).toBeNull();
    restore();
    ptys.set(ID, fakeEntry());
    lifecycle.reap(ID);
    expect(restoredWorkingAt(ID)).toBeNull();
  });

  // The turn ended while no server listened, on a prompt that is over with it and with agents still running.
  it("is waiting for nobody once its finished turn left agents running, though it had asked the user something", () => {
    vi.useFakeTimers();
    const END = Date.now() - 1000;
    ptys.set(ID, fakeEntry({ ws: null, tmux: true }));
    activity.set(ID, { working: true, waiting: true, event: "Notification", dialogs: [{ kind: "permission", at: END - 500 }] });
    noteRestoredWorking([{ id: ID, working: true, at: END - 1000 }]);
    const lifecycle = createSessionLifecycle(makeDeps());
    noteFinishedTurn(ID, END, lifecycle, 2);
    expect(activity.get(ID)).toMatchObject({ working: false, waiting: false, background: 2 });
  });

  it.each(["Stop", "StopFailure"])("ends a detached session again once the %s of a turn whose start was missed is heard", (event) => {
    vi.useFakeTimers();
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: false, presumedIdle: true });
    const lifecycle = createSessionLifecycle(makeDeps());
    lifecycle.setWaiting(ID, true, event);
    expect(activity.get(ID)?.presumedIdle).toBe(true);
    lifecycle.setWorking(ID, false, event);
    expect(activity.get(ID)?.presumedIdle).toBeUndefined();
    lifecycle.setWaiting(ID, false);
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(31_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it("keeps such a session when only its tmux client is lost, whose exit resets the flag with no turn heard of", () => {
    vi.useFakeTimers();
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: false, presumedIdle: true });
    const lifecycle = createSessionLifecycle(makeDeps());
    lifecycle.setWorking(ID, false);
    ptys.set(ID, fakeEntry());
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(31_000);
    expect(activity.get(ID)?.presumedIdle).toBe(true);
    expect(ptys.has(ID)).toBe(true);
  });

  it("arms the timer by that end alone, for a session whose output is read", () => {
    vi.useFakeTimers();
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: false, presumedIdle: true });
    createSessionLifecycle(makeDeps()).setWorking(ID, false, "Stop");
    vi.advanceTimersByTime(31_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it.each([
    ["is over", undefined],
    ["is over, before one that is unread", "UserPromptSubmit"],
  ])("keeps a session of which only a file says that its turn %s, until something is heard from it", (_what, unread) => {
    vi.useFakeTimers();
    const END = Date.now() - 1000;
    ptys.set(ID, fakeEntry());
    activity.set(ID, { working: true, waiting: unread !== undefined, event: unread ?? null });
    noteRestoredWorking([{ id: ID, working: true, at: END - 1000 }]);
    const lifecycle = createSessionLifecycle(makeDeps());
    noteFinishedTurn(ID, END, lifecycle);
    expect(restoredWorkingAt(ID)).toBeNull();
    expect(activity.get(ID)?.working).toBe(false);
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(7 * 24 * 60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
    // As another start of the server finds it, and after a hook that is no turn.
    const [kept] = parseActivityState(JSON.parse(JSON.stringify(buildActivitySnapshot(activity, () => false))), () => true);
    activity.set(ID, kept ?? {});
    noteTurnHeard(ID);
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(7 * 24 * 60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
    // Its next turn is this server's own to follow, and it is idle after that like any other.
    lifecycle.setWaiting(ID, false);
    lifecycle.setWorking(ID, true, "UserPromptSubmit");
    lifecycle.setWorking(ID, false, "Stop");
    vi.advanceTimersByTime(31_000);
    expect(ptys.has(ID)).toBe(false);
  });

  // A reattach within the window is the whole point: a page reload must not cost the session.
  it("cancels a pending reap", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    const lifecycle = createSessionLifecycle(deps);
    ptys.set(ID, fakeEntry());
    lifecycle.armReapForDetached(ID);
    lifecycle.cancelReap(ID);
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
  });

  // A bot job's shell has no hooks, so it always reads as idle; pinned, it outlives its tab's
  // close for as long as the job runs (backends/botJobs), and is an ordinary shell once released.
  it("keeps a pinned session however idle it reads, and treats it normally once unpinned", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    const lifecycle = createSessionLifecycle(deps);
    ptys.set(ID, fakeEntry({ agent: "shell" }));
    pinSession(ID);
    try {
      lifecycle.armReapForDetached(ID);
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(60 * 60_000);
      expect(ptys.has(ID)).toBe(true);
    } finally {
      unpinSession(ID);
    }
    lifecycle.armReapForDetached(ID);
    vi.advanceTimersByTime(31_000);
    expect(ptys.has(ID)).toBe(false);
  });

  // An implementer waits for its review round with its turn ended, and for the user with a dialog open (#4310).
  it.each([
    ["its turn ended", { working: false, waiting: true, event: "Stop", at: 1 }],
    ["it was looked at since", { working: false, waiting: false, event: "Stop", at: 1 }],
    ["it asks the user", { working: true, waiting: true, event: "Notification", at: 1 }],
  ])("keeps a session at work however long it waits, when %s, and ends it once the work is over", (_state, record) => {
    vi.useFakeTimers();
    let isAtWork = true;
    keepForWork("test", (id) => id === ID && isAtWork);
    ptys.set(ID, fakeEntry());
    activity.set(ID, record);
    createSessionLifecycle(makeDeps()).armReapForDetached(ID);
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
    isAtWork = false;
    vi.advanceTimersByTime(40 * 60_000);
    expect(ptys.has(ID)).toBe(false);
  });

  it("keeps a session whose work became known during the grace, and leaves one that is attached", () => {
    vi.useFakeTimers();
    let isAtWork = false;
    keepForWork("test", () => isAtWork);
    ptys.set(ID, fakeEntry());
    createSessionLifecycle(makeDeps()).armReapForDetached(ID);
    isAtWork = true;
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
    ptys.set(ID, fakeEntry({ ws: {} }));
    isAtWork = false;
    vi.advanceTimersByTime(60 * 60_000);
    expect(ptys.has(ID)).toBe(true);
    keepForWork("test", () => false);
  });

  // The timer fires on a session that has since reattached — it must check again, not reap.
  it("does not reap a session that reattached during the grace", () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    ptys.set(ID, fakeEntry());
    createSessionLifecycle(deps).armReapForDetached(ID);
    ptys.set(ID, fakeEntry({ ws: {} })); // the user came back
    vi.advanceTimersByTime(60_000);
    expect(ptys.has(ID)).toBe(true);
  });
});
