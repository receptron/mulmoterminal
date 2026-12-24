// @vitest-environment node
// When the screen may say that a dialog no hook has ended is gone (#4225).
import { describe, expect, it } from "vitest";
import { BASH_DIALOG } from "../../../support/permissionDialog";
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
    ["a question nobody touched", question, HERE, null, false],
    ["a question typed into since, which may have been its Esc", question, HERE, 150, true],
    ["a question from before this server started", question, RESTARTED, null, true],
    ["one only a notification announced", announced, RESTARTED, 150, false],
  ])("%s", (_name, dialog, hostStartedMs, lastWriteMs, expected) => {
    expect(screenDecides(dialog, { hostStartedMs, lastWriteMs })).toBe(expected);
  });
});

describe("dismissedOn", () => {
  it.each([
    ["a permission the phone's strict reader refuses", " Do you want to proceed?\n   1. Yes\n ❯ 2. Yes, and don't ask again\n   3. No"],
    ["one inside a frame", "│ Tool use\n│ ❯ 1. Yes\n│   2. No"],
    [
      "codex's, captured from 0.177.4",
      "  $ touch zz.txt\n\n  1. Yes, proceed (y)\n› 2. Yes, and don't ask again (p)\n  3. No (esc)\n\n  Press enter to confirm",
    ],
    ["a question whose cursor is on its button", "  1. [ ] A\n  2. [x] B\n❯ Submit"],
    ["a menu whose cursor is on its last choice", "  1. Yes\n  2. Yes, always:\n     rm x\n❯ 3. No"],
    ["a menu whose cursor is not drawn, under the prompt that led to it", "❯ do it\n\nWhich way?\n  1. Left\n  2. Right"],
  ])("is false on %s", (_name, screen) => {
    expect(dismissedOn(screen)).toBe(false);
  });

  it.each([
    ["claude's input box under a list it wrote", "  1. first\n  2. second\n\n❯ \n  ? for shortcuts"],
    ["one with a draft in it", "❯ do it\n  1. first\n\n❯ and then"],
    ["a draft that starts like a button", "  1. first\n\n❯ Next steps"],
    ["codex's input", "✔ You approved codex to run touch zz.txt this time\n\n• Done.\n\n› Ask Codex to do anything"],
  ])("is true on %s", (_name, screen) => {
    expect(dismissedOn(screen)).toBe(true);
  });

  it.each([
    null,
    "",
    " \n",
    // Drafts, or what is left of a menu.
    "❯ 1. first draft",
    "❯ 3. No\n\n Esc to cancel",
    "❯ Submit",
    "• Working",
  ])("cannot tell from %j", (screen) => {
    expect(dismissedOn(screen)).toBeNull();
  });

  it("never takes a dialog for gone, however few of its last rows the window shows", () => {
    const rows = BASH_DIALOG.split("\n");
    expect(rows.map((_row, cut) => dismissedOn(rows.slice(cut).join("\n")))).not.toContain(true);
  });
});
