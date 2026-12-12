import { describe, it, expect } from "vitest";
import {
  activityStatus,
  CELL_BACKGROUND_KEY,
  ROSTER_BACKGROUND_KEY,
  ROSTER_STATUS_KEY,
  rosterStatusKey,
  workingInBackground,
} from "../../../src/components/attentionStatus";
import { MARKED_UNREAD_EVENT } from "../../../common/markedUnread";

// Moved here with the function itself (#1139): the grid was its only reader while it lived in
// gridTabs, and the sidebar and tab bar now read the same rule.
describe("activityStatus", () => {
  it("splits waiting into blocked (Notification) vs done (Stop)", () => {
    expect(activityStatus(false, true, "Notification", 0)).toBe("blocked");
    expect(activityStatus(false, true, "Stop", 0)).toBe("done");
    expect(activityStatus(false, true, null, 0)).toBe("done"); // any non-Notification waiting -> done
  });
  it("is working when only working, idle when neither", () => {
    expect(activityStatus(true, false, "UserPromptSubmit", 0)).toBe("working");
    expect(activityStatus(false, false, null, 0)).toBe("idle");
  });
  it("waiting wins over working (a permission pause mid-turn is blocked)", () => {
    expect(activityStatus(true, true, "Notification", 0)).toBe("blocked");
  });
  // An agent too old to send an event, or a hook we do not model, must not read as "stuck": done is
  // the claim that costs less when wrong.
  it("treats an unknown waiting event as done rather than blocked", () => {
    expect(activityStatus(false, true, undefined, 0)).toBe("done");
    expect(activityStatus(false, true, "SomethingNew", 0)).toBe("done");
  });
  // #2299: a row the user marked unread comes back green, never amber.
  it("reads a session marked unread as done", () => {
    expect(activityStatus(false, true, MARKED_UNREAD_EVENT, 0)).toBe("done");
  });
});

// Background work a turn left running reads as working; only its wording differs (#3977).
describe("background work", () => {
  it("reads as working while the main turn is not", () => {
    expect(activityStatus(false, false, "Stop", 2)).toBe("working");
    expect(activityStatus(false, false, "Stop", 0)).toBe("idle");
  });

  it("does not hide a question or an unread finish", () => {
    expect(activityStatus(false, true, "Notification", 2)).toBe("blocked");
    expect(activityStatus(false, true, "Stop", 2)).toBe("done");
  });

  it("is worded as background only when nothing else explains the state", () => {
    expect(workingInBackground(false, false, 1)).toBe(true);
    expect(workingInBackground(true, false, 1)).toBe(false);
    expect(workingInBackground(false, true, 1)).toBe(false);
    expect(workingInBackground(false, false, 0)).toBe(false);
  });

  it("names its own roster word, and the plain one otherwise", () => {
    expect(rosterStatusKey("working", true)).toBe(ROSTER_BACKGROUND_KEY);
    expect(rosterStatusKey("working", false)).toBe(ROSTER_STATUS_KEY.working);
    expect(CELL_BACKGROUND_KEY).toBe("status.cell.background");
  });
});
