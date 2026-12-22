// @vitest-environment node
import { describe, expect, it } from "vitest";
import { IDLE_PROMPT_EVENT } from "../../../../server/session/activity/activity-hook.js";
import { openDialogOf, type DialogSignals, type TimedCall } from "../../../../server/session/overview/openDialog.js";

const QUIET: DialogSignals = {
  questionOpen: false,
  permission: "unknown",
  permissionAgentId: undefined,
  newestHookEvent: "PostToolUse",
  leftOpen: { turn: false, dialog: false },
  recordedAsBlocked: false,
};
const asked: TimedCall = {
  toolUseId: "q1",
  toolName: "AskUserQuestion",
  toolInput: { questions: [{ question: "Which?", header: "", options: [{ label: "A" }], multiSelect: false }] },
  status: "running",
  at: 50,
};
const bash: TimedCall = { toolUseId: "b1", toolName: "Bash", toolInput: { command: "ls" }, status: "running", at: 70 };
const subagentCall: TimedCall = { toolUseId: "s1", toolName: "Read", toolInput: {}, status: "running", at: 90, agentId: "sub" };

describe("openDialogOf", () => {
  it("reads an open question whatever the newest hook, waiting since it was asked", () => {
    expect(openDialogOf("s", { ...QUIET, questionOpen: true }, [asked])).toMatchObject({ question: { toolUseId: "q1", sessionId: "s" }, sinceMs: 50 });
  });

  it("reads an open permission request under a background subagent's newer hooks, waiting since its call", () => {
    expect(openDialogOf("s", { ...QUIET, permission: "open" }, [bash, subagentCall])).toEqual({ question: null, sinceMs: 70 });
  });

  it("counts a subagent's own request from its own call", () => {
    expect(openDialogOf("s", { ...QUIET, permission: "open", permissionAgentId: "sub" }, [bash, subagentCall])).toEqual({ question: null, sinceMs: 90 });
  });

  it("takes the hook's word for an agent that records no request", () => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent: "Notification" }, [])).toEqual({ question: null, sinceMs: null });
  });

  it("does not take it for a request that is gone", () => {
    expect(openDialogOf("s", { ...QUIET, permission: "gone", newestHookEvent: "Notification", recordedAsBlocked: true }, [bash])).toBeNull();
  });

  it.each([IDLE_PROMPT_EVENT, "Stop", "PostToolUse"])("reads nothing from %s, though the record still says blocked", (newestHookEvent) => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent, recordedAsBlocked: true }, [])).toBeNull();
  });

  it("trusts the record of a session no hook was heard from, with an unknown start", () => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent: undefined, recordedAsBlocked: true }, [])).toEqual({ question: null, sinceMs: null });
  });

  it("keeps a dialog the last process left open, whatever the newest hook", () => {
    expect(openDialogOf("s", { ...QUIET, leftOpen: { turn: true, dialog: true } }, [])).toEqual({ question: null, sinceMs: null });
  });

  it("keeps a question asked in a turn the last process left open", () => {
    expect(openDialogOf("s", { ...QUIET, leftOpen: { turn: true, dialog: false } }, [asked, subagentCall])).toMatchObject({
      question: { toolUseId: "q1" },
      sinceMs: 50,
    });
  });

  it("does not take an open turn for a dialog, nor a running record for a question", () => {
    expect(openDialogOf("s", { ...QUIET, leftOpen: { turn: true, dialog: false } }, [bash])).toBeNull();
    expect(openDialogOf("s", QUIET, [asked])).toBeNull();
  });
});
