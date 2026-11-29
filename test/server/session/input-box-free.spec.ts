// @vitest-environment node
// Whether the newest hook event says a session's input box is free, which is what lets the chat's
// sender empty it before typing. The idle nudge replaces Stop about a minute into an idle and means
// the same; every other event is a turn, a dialog, or nothing known.
import { describe, it, expect } from "vitest";
import { inputBoxFreeAfter } from "../../../server/session/input-box-free.js";
import { IDLE_PROMPT_EVENT, nextHookEvent } from "../../../server/session/activity/activity-hook.js";

describe("inputBoxFreeAfter", () => {
  it("is free after a finished turn", () => {
    expect(inputBoxFreeAfter("Stop")).toBe(true);
  });

  it("is free after the idle nudge that follows one", () => {
    expect(inputBoxFreeAfter(IDLE_PROMPT_EVENT)).toBe(true);
    expect(inputBoxFreeAfter(nextHookEvent("Stop", "Notification", "idle_prompt"))).toBe(true);
  });

  it.each(["UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Notification", "StopFailure", "SessionStart", "MarkedUnread"])(
    "is not free after %s",
    (event) => {
      expect(inputBoxFreeAfter(event)).toBe(false);
    },
  );

  it("is not free when no hook has arrived", () => {
    expect(inputBoxFreeAfter(undefined)).toBe(false);
  });

  it.each(["", "stop", "Stop ", "Notification:idle", "Notification:permission_prompt"])("is not free for a near miss %j", (event) => {
    expect(inputBoxFreeAfter(event)).toBe(false);
  });

  // A dialog opening after the nudge takes the box again.
  it("is not free once a dialog follows the nudge", () => {
    expect(inputBoxFreeAfter(nextHookEvent(IDLE_PROMPT_EVENT, "Notification", "permission_prompt"))).toBe(false);
  });
});
