// @vitest-environment node
import { describe, expect, it } from "vitest";
import { IDLE_PROMPT_EVENT } from "../../../../server/session/activity/activity-hook.js";
import { openDialogOf, type DialogSignals, type TimedCall } from "../../../../server/session/overview/openDialog.js";

const QUIET: DialogSignals = {
  openQuestions: 0,
  newestHookEvent: "PostToolUse",
  permissionOpen: false,
  permissionAgentId: undefined,
  working: true,
  prompted: true,
  recordedAsBlocked: false,
};
const UNHEARD: DialogSignals = { ...QUIET, newestHookEvent: undefined, prompted: false };
const asked: TimedCall = {
  toolUseId: "q1",
  toolName: "AskUserQuestion",
  toolInput: { questions: [{ question: "Which?", header: "", options: [{ label: "A" }], multiSelect: false }] },
  status: "running",
  at: 50,
};
const bash: TimedCall = { toolUseId: "b1", toolName: "Bash", toolInput: { command: "ls" }, status: "running", at: 70 };
const subagentCall: TimedCall = { toolUseId: "s1", toolName: "Read", toolInput: {}, status: "running", at: 90, agentId: "sub" };

describe("openDialogOf, once a hook has been heard", () => {
  it("reads an open question whatever the newest hook, waiting since it was asked", () => {
    expect(openDialogOf("s", { ...QUIET, openQuestions: 1 }, [asked])).toMatchObject({ question: { toolUseId: "q1", sessionId: "s" }, sinceMs: 50 });
  });

  it("reads a permission prompt, waiting since its call", () => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent: "Notification" }, [bash])).toEqual({ question: null, sinceMs: 70 });
  });

  it("keeps a permission prompt when a background subagent posts the newest hook", () => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent: "PreToolUse", permissionOpen: true }, [bash, subagentCall])).toEqual({ question: null, sinceMs: 70 });
  });

  it("counts a subagent's own request from its own call", () => {
    expect(openDialogOf("s", { ...QUIET, permissionOpen: true, permissionAgentId: "sub" }, [bash, subagentCall])).toEqual({ question: null, sinceMs: 90 });
  });

  it("does not revive a question a new prompt went past", () => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent: "UserPromptSubmit" }, [asked])).toBeNull();
  });

  it.each([IDLE_PROMPT_EVENT, "Stop", "PostToolUse"])("reads nothing from %s, though the record still says blocked", (newestHookEvent) => {
    expect(openDialogOf("s", { ...QUIET, newestHookEvent, recordedAsBlocked: true }, [])).toBeNull();
  });
});

describe("openDialogOf, after a restart", () => {
  it("trusts the record when it says blocked, with an unknown start", () => {
    expect(openDialogOf("s", { ...UNHEARD, recordedAsBlocked: true }, [])).toEqual({ question: null, sinceMs: null });
  });

  it("finds a question whose attention mark was cleared by viewing it", () => {
    expect(openDialogOf("s", UNHEARD, [asked])?.question?.toolUseId).toBe("q1");
  });

  it("keeps it when a background subagent's is the first hook heard", () => {
    expect(openDialogOf("s", { ...UNHEARD, newestHookEvent: "PreToolUse" }, [asked, subagentCall])).toMatchObject({
      question: { toolUseId: "q1" },
      sinceMs: 50,
    });
  });

  it("does not revive a question its turn ended without", () => {
    expect(openDialogOf("s", { ...UNHEARD, working: false }, [asked])).toBeNull();
  });

  it("reads nothing where nothing was recorded", () => {
    expect(openDialogOf("s", UNHEARD, [bash])).toBeNull();
  });
});
