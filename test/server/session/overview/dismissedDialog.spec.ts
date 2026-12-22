// @vitest-environment node
// When the screen may say that a dialog no hook has ended is gone (#4225).
import { describe, expect, it } from "vitest";
import type { OpenDialog } from "../../../../server/session/activity/open-dialogs.js";
import { dismissedOn, screenDecides } from "../../../../server/session/overview/dismissedDialog.js";

const permission: OpenDialog = { kind: "permission", at: 100, call: "digest" };
const announced: OpenDialog = { kind: "permission", at: 100 };
const question: OpenDialog = { kind: "question", at: 100, toolUseId: "q1" };
const [HERE, RESTARTED] = [50, 200];

describe("screenDecides", () => {
  it.each([
    ["a permission nobody touched", permission, HERE, null, false],
    ["one last typed into before it opened", permission, HERE, 99, false],
    ["one typed into since", permission, HERE, 100, true],
    ["one from before this server started", permission, RESTARTED, null, true],
    ["a question typed into, whose own hook says when it closes", question, HERE, 150, false],
    ["a question from before this server started", question, RESTARTED, null, true],
    ["one only a notification announced", announced, RESTARTED, 150, false],
  ])("%s", (_name, dialog, hostStartedMs, lastWriteMs, expected) => {
    expect(screenDecides(dialog, { hostStartedMs, lastWriteMs })).toBe(expected);
  });
});

describe("dismissedOn", () => {
  it.each([
    ["a dialog the phone's strict reader refuses", " Do you want to proceed?\n   1. Yes\n ❯ 2. Yes, and don't ask again\n   3. No"],
    ["one inside a frame", "│ Tool use\n│ ❯ 1. Yes\n│   2. No"],
    [
      "codex's, captured from 0.177.4",
      "  $ touch zz.txt\n\n  1. Yes, proceed (y)\n› 2. Yes, and don't ask again (p)\n  3. No (esc)\n\n  Press enter to confirm",
    ],
    ["a blank screen", " \n"],
    ["a screen that could not be read", null],
  ])("keeps a permission request on %s", (_name, screen) => {
    expect(dismissedOn(screen, permission)).toBe(false);
  });

  it("lets it go at an input box, whatever numbered text is above", () => {
    expect(dismissedOn("  1. first\n  2. second\n\n❯ \n  ? for shortcuts", permission)).toBe(true);
  });

  it("lets codex's go once it is back at its input", () => {
    expect(dismissedOn("✔ You approved codex to run touch zz.txt this time\n\n• Done.\n\n› Ask Codex to do anything", permission)).toBe(true);
  });

  it("keeps a question whose cursor is on a row with no number", () => {
    expect(dismissedOn("  1. [ ] A\n  2. [x] B\n❯ Submit", question)).toBe(false);
    expect(dismissedOn("Done.\n\n❯ ", question)).toBe(true);
  });
});
