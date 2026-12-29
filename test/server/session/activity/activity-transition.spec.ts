// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  nextActivity,
  nextBackgroundActivity,
  nextDialogActivity,
  readsAsRunning,
  sessionRow,
  shouldRefreshReply,
} from "../../../../server/session/activity/activity-transition.js";
import { SESSION_AGENTS } from "../../../../common/sessionAgent.js";
import { DIALOG_EVENT } from "../../../../common/dialogEvent";

const NOW = 1_700_000_000_000;

describe("nextActivity", () => {
  describe("no-op detection", () => {
    it("reports no change when the flag already holds that value", () => {
      // Every hook calls a setter; without this an idle session would republish its row
      // on each one, waking every subscribed client for nothing.
      expect(nextActivity({ working: true }, { working: true }, undefined, NOW)).toBeNull();
      expect(nextActivity({ waiting: false }, { waiting: false }, undefined, NOW)).toBeNull();
    });

    it("treats an absent flag as false, so clearing an unset one is a no-op", () => {
      expect(nextActivity({}, { working: false }, undefined, NOW)).toBeNull();
      expect(nextActivity(undefined, { waiting: false }, undefined, NOW)).toBeNull();
      expect(nextActivity({ waiting: true }, { working: false }, undefined, NOW)).toBeNull();
    });

    it("reports a change even when only the event would differ", () => {
      // The flag is what decides; an event alone must not trigger a write.
      expect(nextActivity({ working: true, event: "A" }, { working: true }, "B", NOW)).toBeNull();
    });
  });

  describe("setting a flag", () => {
    it("records the new value and the time", () => {
      expect(nextActivity(undefined, { working: true }, "UserPromptSubmit", NOW)).toEqual({
        working: true,
        event: "UserPromptSubmit",
        at: NOW,
      });
    });

    it("keeps the other flag untouched", () => {
      expect(nextActivity({ working: true, waiting: true, event: "Stop", at: 1 }, { working: false }, undefined, NOW)).toEqual({
        working: false,
        waiting: true,
        event: "Stop",
        at: NOW,
      });
    });

    it("clears a set flag", () => {
      expect(nextActivity({ waiting: true, event: "Notification", at: 1 }, { waiting: false }, undefined, NOW)).toEqual({
        waiting: false,
        event: "Notification",
        at: NOW,
      });
    });

    it("always advances `at`, so the record reflects this change", () => {
      expect(nextActivity({ working: false, at: 1 }, { working: true }, undefined, NOW)?.at).toBe(NOW);
    });
  });

  describe("event label", () => {
    it("takes the event it was given", () => {
      expect(nextActivity({ event: "Stop" }, { working: true }, "UserPromptSubmit", NOW)?.event).toBe("UserPromptSubmit");
    });

    it("keeps the previous event when none is given", () => {
      // A change carrying no event must not blank a row that was labelled "Notification" —
      // the label is what the UI shows for why the session wants attention.
      expect(nextActivity({ waiting: true, event: "Notification" }, { working: true }, undefined, NOW)?.event).toBe("Notification");
    });

    it("is null when neither the change nor the previous record has one", () => {
      expect(nextActivity(undefined, { working: true }, undefined, NOW)?.event).toBeNull();
      expect(nextActivity({ event: null }, { working: true }, undefined, NOW)?.event).toBeNull();
    });

    it("prefers an explicit empty event over the previous one", () => {
      // "" is a given value, not an absent one — `??` only falls through on null/undefined.
      expect(nextActivity({ event: "Stop" }, { working: true }, "", NOW)?.event).toBe("");
    });
  });

  it("does not mutate the record it was given", () => {
    const prev = { working: false, event: "Stop", at: 1 };
    nextActivity(prev, { working: true }, "UserPromptSubmit", NOW);
    expect(prev).toEqual({ working: false, event: "Stop", at: 1 });
  });

  it("drives both setters identically apart from which flag moves", () => {
    const prev = { event: "Stop", at: 1 };
    expect(nextActivity(prev, { working: true }, undefined, NOW)).toEqual({ working: true, event: "Stop", at: NOW });
    expect(nextActivity(prev, { waiting: true }, undefined, NOW)).toEqual({ waiting: true, event: "Stop", at: NOW });
  });
});

// The row every subscribed client renders from. Defaults are applied here so a session
// with no activity yet reads as idle rather than arriving with holes the UI must guess at.
describe("sessionRow", () => {
  it("fills every field for a session with no activity yet", () => {
    expect(sessionRow("S", undefined, null, {})).toEqual({
      id: "S",
      cwd: null,
      working: false,
      waiting: false,
      event: null,
      background: 0,
      changedAt: null,
      lastPrompt: null,
      aiTitle: null,
      lastResponse: null,
      memo: null,
      quiet: false,
    });
  });

  it("carries a notify:false session's quiet mark (#4046)", () => {
    expect(sessionRow("S", undefined, null, {}, true).quiet).toBe(true);
  });

  it("carries the activity flags and label through", () => {
    const row = sessionRow("S", { working: true, waiting: true, event: "Stop", at: 1 }, "/ws", {});
    expect(row).toMatchObject({ working: true, waiting: true, event: "Stop", cwd: "/ws" });
  });

  it("publishes `at` as changedAt, not under the record's own name", () => {
    const row = sessionRow("S", { working: true, at: 999 }, null, {});
    expect(row.changedAt).toBe(999);
    expect(Object.keys(row)).not.toContain("at");
  });

  it("carries the roster texts, defaulting each missing one to null", () => {
    expect(sessionRow("S", undefined, null, { lastPrompt: "p", lastResponse: "r" })).toMatchObject({
      lastPrompt: "p",
      aiTitle: null,
      lastResponse: "r",
    });
  });

  it("keeps an empty text as empty rather than turning it into null", () => {
    // `/clear` blanks the prompt deliberately: "" beats the transcript fallback the
    // reader applies, while null would let the pre-clear prompt resurface.
    expect(sessionRow("S", undefined, null, { lastPrompt: "", lastResponse: "" })).toMatchObject({
      lastPrompt: "",
      lastResponse: "",
    });
  });

  // A memo is what the cell header, the sidebar and the phone all name the session by, and this
  // row is how an edit in one tab reaches the others.
  it("carries the memo, and publishes null for a session with none", () => {
    expect(sessionRow("S", undefined, null, { memo: "release check" }).memo).toBe("release check");
    expect(sessionRow("S", undefined, null, {}).memo).toBeNull();
  });

  it("keeps a null cwd, which is what a reaped session has", () => {
    expect(sessionRow("S", { working: true }, null, {}).cwd).toBeNull();
  });
});

describe("shouldRefreshReply", () => {
  it("refreshes when a turn just ended and there is a transcript to read", () => {
    expect(shouldRefreshReply({ waiting: true }, "/ws", false, "claude")).toBe(true);
  });

  it("does not refresh a session that is not waiting", () => {
    // Re-reading on every publish would put a file read in the path of each hook.
    expect(shouldRefreshReply({ working: true }, "/ws", false, "claude")).toBe(false);
    expect(shouldRefreshReply({ waiting: false }, "/ws", false, "claude")).toBe(false);
    expect(shouldRefreshReply({}, "/ws", false, "claude")).toBe(false);
    expect(shouldRefreshReply(undefined, "/ws", false, "claude")).toBe(false);
  });

  it("does not refresh without a cwd — there is no transcript to read", () => {
    expect(shouldRefreshReply({ waiting: true }, null, false, "claude")).toBe(false);
    expect(shouldRefreshReply({ waiting: true }, "", false, "claude")).toBe(false);
  });

  // The read is of claude's transcript. codex and cursor end turns with `waiting` too, and for them
  // it would look for a file that is not their conversation (#2124).
  it("refreshes only a claude session", () => {
    expect(shouldRefreshReply({ waiting: true }, "/ws", false, "claude")).toBe(true);
    SESSION_AGENTS.filter((agent) => agent !== "claude").forEach((agent) => {
      expect(shouldRefreshReply({ waiting: true }, "/ws", false, agent)).toBe(false);
    });
    expect(shouldRefreshReply({ waiting: true }, "/ws", false, undefined)).toBe(false);
  });

  it("does not refresh a cleared session — its transcript is the conversation the user ended", () => {
    // The turn that ends AFTER a /clear is the one that used to put the pre-clear reply back
    // into the roster (#1085): waiting is true and the cwd is right, so only this says no.
    expect(shouldRefreshReply({ waiting: true }, "/ws", true, "claude")).toBe(false);
  });
});

describe("nextDialogActivity", () => {
  it("raises waiting under the dialog label on a fresh session", () => {
    expect(nextDialogActivity(undefined, NOW)).toEqual({ waiting: true, event: DIALOG_EVENT, at: NOW });
  });

  it("raises it on a running turn, keeping working", () => {
    expect(nextDialogActivity({ working: true, waiting: false, event: "PreToolUse", at: 1 }, NOW)).toEqual({
      working: true,
      waiting: true,
      event: DIALOG_EVENT,
      at: NOW,
    });
  });

  // The case nextActivity drops: `waiting` already true from an unread turn, under another label.
  it.each(["Stop", "UserPromptSubmit", "MarkedUnread", null])("relabels a session already waiting under %s", (event) => {
    const next = nextDialogActivity({ working: true, waiting: true, event, at: 1 }, NOW);
    expect(next).toEqual({ working: true, waiting: true, event: DIALOG_EVENT, at: NOW });
  });

  it("relabels a session already waiting with no label at all", () => {
    expect(nextDialogActivity({ working: true, waiting: true }, NOW)).toEqual({ working: true, waiting: true, event: DIALOG_EVENT, at: NOW });
  });

  it("is a no-op when the session already reads as blocked on a dialog", () => {
    expect(nextDialogActivity({ working: true, waiting: true, event: DIALOG_EVENT, at: 1 }, NOW)).toBeNull();
    expect(nextDialogActivity({ waiting: true, event: DIALOG_EVENT }, NOW)).toBeNull();
  });

  it("writes when the label is the dialog's but the flag is down", () => {
    expect(nextDialogActivity({ working: true, waiting: false, event: DIALOG_EVENT, at: 1 }, NOW)?.waiting).toBe(true);
  });

  it("does not mutate the record it was given", () => {
    const prev = { working: true, waiting: true, event: "Stop", at: 1 };
    nextDialogActivity(prev, NOW);
    expect(prev).toEqual({ working: true, waiting: true, event: "Stop", at: 1 });
  });

  it("is the label the UI reads as blocked", () => {
    expect(DIALOG_EVENT).toBe("Notification");
  });
});

describe("nextBackgroundActivity", () => {
  it("records a new count, stamped and labelled", () => {
    expect(nextBackgroundActivity({ working: true, event: "PreToolUse", at: 1 }, 2, "Stop", 5)).toEqual({
      working: true,
      event: "Stop",
      background: 2,
      unawaited: 0,
      resultPending: true,
      at: 5,
    });
  });

  it("is a no-op when the count did not move, absent counting as none", () => {
    expect(nextBackgroundActivity({ background: 2, resultPending: true }, 2, "Stop", 5)).toBeNull();
    expect(nextBackgroundActivity({}, 0, "Stop", 5)).toBeNull();
    expect(nextBackgroundActivity(undefined, 0, "Stop", 5)).toBeNull();
  });

  it("records a drop to none", () => {
    expect(nextBackgroundActivity({ background: 1, event: "Stop" }, 0, undefined, 9)).toEqual({
      background: 0,
      unawaited: 0,
      resultPending: false,
      event: "Stop",
      at: 9,
    });
  });

  it("says that the end of a turn that left some is still to be told, even when the count did not move, for a Stop alone", () => {
    expect(nextBackgroundActivity({ background: 2, resultPending: false }, 2, "Stop", 9)).toMatchObject({ resultPending: true });
    expect(nextBackgroundActivity({ background: 1, resultPending: true }, 2, "StopFailure", 9)).toMatchObject({ resultPending: false });
    expect(nextBackgroundActivity({}, 1, "EndedWhileDown", 9)).toMatchObject({ resultPending: false });
  });

  it("records tasks that turn out to be unawaited, even when the count of the rest stays", () => {
    expect(nextBackgroundActivity({ background: 1, event: "Stop" }, 0, undefined, 9, 1)).toMatchObject({ background: 0, unawaited: 1 });
    expect(nextBackgroundActivity({ background: 0, unawaited: 1 }, 0, "Stop", 9)).toMatchObject({ unawaited: 0 });
    expect(nextBackgroundActivity({ background: 0, unawaited: 1 }, 0, "Stop", 9, 1)).toBeNull();
  });
});

describe("sessionRow background", () => {
  it("carries the count, and none for a record without one", () => {
    expect(sessionRow("s", { background: 3 }, null, {}).background).toBe(3);
    expect(sessionRow("s", {}, null, {}).background).toBe(0);
    expect(sessionRow("s", undefined, null, {}).background).toBe(0);
  });
});

describe("readsAsRunning", () => {
  it.each([
    [undefined, false],
    [{}, false],
    [{ working: true }, true],
    [{ background: 2 }, true],
    [{ working: true, waiting: true }, false],
    [{ waiting: true, background: 2 }, false],
  ])("%o: %s", (record, expected) => {
    expect(readsAsRunning(record)).toBe(expected);
  });
});
