// @vitest-environment node
// What ends a turn or a dialog the last host process left open (#4225).
import { afterEach, describe, expect, it } from "vitest";
import { DIALOG_EVENT } from "../../../../common/dialogEvent.js";
import { forgetLeftOpen, leftOpenAfterHook, leftOpenOf, noteLeftOpen } from "../../../../server/session/activity/left-open.js";

const ID = "left-open";
const BOTH = { turn: true, dialog: true };
const left = (): void => noteLeftOpen(ID, { working: true, waiting: true, event: DIALOG_EVENT });
afterEach(() => forgetLeftOpen(ID));

describe("what was left open", () => {
  it("is what the record says, and an unread turn is no dialog", () => {
    left();
    expect(leftOpenOf(ID)).toEqual(BOTH);
    forgetLeftOpen(ID);
    noteLeftOpen(ID, { working: false, waiting: true, event: "Stop" });
    expect(leftOpenOf(ID)).toEqual({ turn: false, dialog: false });
  });

  it.each(["Stop", "StopFailure", "UserPromptSubmit"])("ends with %s", (event) => {
    left();
    leftOpenAfterHook(ID, { event });
    expect(leftOpenOf(ID)).toEqual({ turn: false, dialog: false });
  });

  it("ends when the conversation changes, not when another process of the cell starts up", () => {
    left();
    leftOpenAfterHook(ID, { event: "SessionStart", source: "startup" });
    expect(leftOpenOf(ID)).toEqual(BOTH);
    leftOpenAfterHook(ID, { event: "SessionStart", source: "clear" });
    expect(leftOpenOf(ID)).toEqual({ turn: false, dialog: false });
  });

  it("loses its dialog, not its turn, to a tool call of the main agent", () => {
    left();
    leftOpenAfterHook(ID, { event: "PostToolUse" });
    expect(leftOpenOf(ID)).toEqual({ turn: true, dialog: false });
  });

  it("outlives a subagent's hooks and a notification", () => {
    left();
    leftOpenAfterHook(ID, { event: "PreToolUse", agentId: "sub" });
    leftOpenAfterHook(ID, { event: "Notification" });
    expect(leftOpenOf(ID)).toEqual(BOTH);
  });
});
