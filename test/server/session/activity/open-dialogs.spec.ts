// @vitest-environment node
// What opens a session's dialog and what ends it (#4225).
import { describe, expect, it } from "vitest";
import { nextOpenDialogs, readOpenDialogs, type DialogHook, type OpenDialog } from "../../../../server/session/activity/open-dialogs.js";
import { seededRandom } from "../../../helpers/seededRandom.js";

const BASH = { toolName: "Bash", toolInput: { command: "rm x" } };
const EDIT = { toolName: "Edit", toolInput: { file_path: "/w/a.ts" } };
const ASK_TOOL = { toolName: "AskUserQuestion", toolInput: {}, toolUseId: "q1" };

/** Hooks in order, one per tick, unless one says when it happened. */
const after = (...hooks: (Omit<DialogHook, "at"> & { at?: number })[]): readonly OpenDialog[] =>
  hooks.reduce<readonly OpenDialog[]>((open, hook, index) => nextOpenDialogs(open, { at: index + 1, ...hook }), []);
const permission = (agentId?: string) => ({ event: "PermissionRequest", ...BASH, agentId });
const question = { event: "PreToolUse", ...ASK_TOOL };

describe("what opens a dialog", () => {
  it("is a question's call, a permission request, or a notification of one nothing else announced", () => {
    expect(after(question)).toEqual([{ kind: "question", at: 1, toolUseId: "q1" }]);
    expect(after(permission("sub"))).toMatchObject([{ kind: "permission", at: 1, agentId: "sub" }]);
    expect(after({ event: "Notification", notificationType: "permission_prompt" })).toEqual([{ kind: "permission", at: 1 }]);
  });

  it("is not the notification or the request that follows one already open, which keeps its time", () => {
    const note = { event: "Notification", notificationType: "permission_prompt" };
    expect(after(question, { event: "PermissionRequest", ...ASK_TOOL }, note)).toEqual(after(question));
    expect(after(permission(), note)).toEqual(after(permission()));
  });

  it("is a subagent's own notification while another agent's dialog is open, but not one that names no agent", () => {
    const note = { event: "Notification", notificationType: "permission_prompt" };
    expect(after(question, { ...note, agentId: "sub" })).toHaveLength(2);
    expect(after(permission("sub"), { ...note, agentId: "sub" })).toEqual(after(permission("sub")));
    expect(after(permission("sub"), note)).toHaveLength(1);
  });

  it("is each codex approval, which arrives as a notification naming its call", () => {
    const asks = (at: number) => ({ event: "Notification", notificationType: "permission_prompt", ...BASH, at });
    expect(after(asks(1), asks(5))).toEqual([{ kind: "permission", at: 5, call: expect.any(String) }]);
  });

  it.each(["idle_prompt", "auth_success"])("is not a %s notification", (notificationType) => {
    expect(after({ event: "Notification", notificationType })).toEqual([]);
  });

  it("is one for each agent at a time, and another agent's stays", () => {
    expect(after(permission("sub"), question)).toHaveLength(2);
    expect(after(permission(), { event: "PermissionRequest", ...EDIT })).toMatchObject([{ at: 2 }]);
  });
});

describe("a form an MCP server asks for", () => {
  const form = (notificationType: string, agentId?: string) => ({ event: "Notification", notificationType, agentId });

  it.each(["elicitation_response", "elicitation_complete"])("ends on its own %s, which ends no other dialog", (over) => {
    expect(after(form("elicitation_dialog"), form(over))).toEqual([]);
    expect(after(form("elicitation_dialog"), form(over, "sub"))).toHaveLength(1);
    expect(after(permission(), form(over))).toHaveLength(1);
    expect(after(form("permission_prompt"), form(over))).toHaveLength(1);
    expect(after(question, form(over))).toHaveLength(1);
  });

  it("is a dialog of its own beside another agent's, and not over its own agent's", () => {
    expect(after(permission("sub"), form("elicitation_dialog"))).toHaveLength(2);
    expect(after(question, form("elicitation_dialog"))).toEqual(after(question));
    expect(after(form("elicitation_dialog"), form("elicitation_dialog"))).toEqual(after(form("elicitation_dialog")));
  });

  it("stands beside its own agent's permission request, whichever came first, and each ends by itself", () => {
    const kinds = (...hooks: Parameters<typeof after>) => after(...hooks).map(({ kind }) => kind);
    const opened = form("elicitation_dialog");
    const bashEnds = { event: "PostToolUse", ...BASH };
    expect(kinds(permission(), opened)).toEqual(["permission", "form"]);
    expect(kinds(opened, permission())).toEqual(["form", "permission"]);
    expect(kinds(permission(), opened, bashEnds)).toEqual(["form"]);
    expect(kinds(permission(), opened, form("elicitation_response"))).toEqual(["permission"]);
    expect(kinds(permission(), opened, { event: "PermissionRequest", ...EDIT })).toEqual(["form", "permission"]);
    expect(kinds(permission(), opened, { event: "Stop" })).toEqual([]);
  });

  it.each(["PostToolUse", "PostToolUseFailure"])("ends on the %s of an MCP tool, and of no other", (event) => {
    expect(after(form("elicitation_dialog"), { event, ...BASH })).toHaveLength(1);
    expect(after(form("elicitation_dialog"), { event, toolName: "mcp__shop__order", toolInput: {} })).toEqual([]);
  });
});

describe("what ends a dialog", () => {
  it("is its own call's end, not another call's that ran beside it", () => {
    expect(after(permission(), { event: "PostToolUse", ...EDIT })).toHaveLength(1);
    expect(after(permission(), { event: "PostToolUse", toolName: "Bash", toolInput: { command: "ls" } })).toHaveLength(1);
    expect(after(permission(), { event: "PostToolUse", ...BASH })).toEqual([]);
    expect(after(question, { event: "PostToolUse", ...BASH, toolUseId: "b1" })).toHaveLength(1);
    expect(after(question, { event: "PostToolUse", ...ASK_TOOL })).toEqual([]);
  });

  it("is the asking agent going on, whichever agent that is, and not another one", () => {
    const next = (agentId?: string) => ({ event: "PreToolUse", ...EDIT, agentId });
    expect(after(permission(), next("sub"))).toHaveLength(1);
    expect(after(permission("sub"), next())).toHaveLength(1);
    expect(after(permission("sub"), next("sub"))).toEqual([]);
    expect(after(permission(), next())).toEqual([]);
    expect(after(permission("sub"), { event: "Stop" })).toHaveLength(1);
  });

  it("is a prompt taken or a conversation changed, for every agent's", () => {
    const both = [permission("sub"), question];
    expect(after(...both, { event: "UserPromptSubmit" })).toEqual([]);
    expect(after(...both, { event: "SessionStart", source: "clear" })).toEqual([]);
  });

  it("is nothing another process of the cell reports", () => {
    expect(after(question, { event: "SessionStart", source: "startup" }, { event: "SessionEnd" })).toHaveLength(1);
  });

  it("is nothing that happened before it opened, as a rollout read late reports", () => {
    const approval = { event: "Notification", notificationType: "permission_prompt", at: 50 };
    expect(after(approval, { event: "UserPromptSubmit", at: 40 })).toHaveLength(1);
    expect(after(approval, { event: "Stop", at: 60 })).toEqual([]);
  });
});

it("never holds two for one agent but a form beside its permission, and is the same list when nothing changed", () => {
  const { pick } = seededRandom(4225);
  const events = ["PreToolUse", "PostToolUse", "PermissionRequest", "Notification", "Stop", "UserPromptSubmit", "SessionStart"];
  Array.from({ length: 5000 }).reduce<readonly OpenDialog[]>((open, _unused, at) => {
    const notificationType = pick([undefined, "permission_prompt", "elicitation_dialog"]);
    const next = nextOpenDialogs(open, {
      event: pick(events),
      notificationType,
      at,
      agentId: pick([undefined, "a", "b"]),
      ...pick<object>([BASH, EDIT, ASK_TOOL]),
    });
    const kindsOf = (agent: string | undefined) => next.filter(({ agentId }) => agentId === agent).map(({ kind }) => kind);
    [undefined, "a", "b"].map(kindsOf).forEach((kinds) => {
      if (kinds.length > 1) expect(kinds.toSorted()).toEqual(["form", "permission"]);
    });
    if (JSON.stringify(next) === JSON.stringify(open)) expect(next).toBe(open);
    return next;
  }, []);
});

it("reads back what it wrote, and drops what is not a dialog", () => {
  const open = after(permission("sub"), question, { event: "Notification", notificationType: "elicitation_dialog", agentId: "other" });
  expect(open.map(({ kind }) => kind)).toEqual(["permission", "question", "form"]);
  expect(readOpenDialogs(JSON.parse(JSON.stringify(open)))).toEqual(open);
  expect(readOpenDialogs([{ kind: "other", at: 1 }, { kind: "question" }, null, { kind: "question", at: 1, agentId: 3 }])).toEqual([]);
  expect(readOpenDialogs("x")).toEqual([]);
});
