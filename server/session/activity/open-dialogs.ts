// Which dialogs a session is stopped on (#4225): opened by the hook that announces one, ended only by what
// ends that one. An agent stopped on a dialog runs nothing else, so each agent of a session (the main one,
// its subagents) has at most one, but for a permission request and a form of calls made side by side: nothing
// reports that the request was granted, so it stays until its call ends. Kept with the activity record, so a
// restart does not lose it. Pure.
import { SUBAGENT_STOP_EVENT } from "./background-tasks.js";
import { createHash } from "node:crypto";
import { ASK_QUESTION_TOOL } from "../../../common/askQuestion.js";
import { isRecord } from "../../../common/isRecord.js";
import { isUnknownArray } from "../../../common/isUnknownArray.js";
import { PERMISSION_REQUEST_EVENT } from "../permissionPrompt.js";
import { FORM_OPEN_EVENT, nextHookEvent } from "./activity-hook.js";
import { speaksForConversation } from "./conversation-hook.js";

export interface OpenDialog {
  /** A form is one an MCP server asks for. */
  kind: "question" | "permission" | "form";
  at: number;
  /** The subagent that is stopped; absent for the main agent. */
  agentId?: string;
  /** A question's call. A permission request names none. */
  toolUseId?: string;
  /** Digest of the call a permission request is about; absent when only a Notification announced it. */
  call?: string;
}

export interface DialogHook {
  event: string;
  /** When it happened: a turn boundary read late from a rollout ends nothing newer than itself. */
  at: number;
  agentId?: string | undefined;
  source?: unknown;
  notificationType?: string | undefined;
  toolName?: string | undefined;
  toolUseId?: string | undefined;
  toolInput?: unknown;
}

const NONE: readonly OpenDialog[] = [];
const ENDS_CALL: ReadonlySet<string> = new Set(["PostToolUse", "PostToolUseFailure"]);
const ENDS_TURN: ReadonlySet<string> = new Set(["Stop", "StopFailure", SUBAGENT_STOP_EVENT]);

const ELICITATION = "elicitation_dialog";
const ENDS_ELICITATION: ReadonlySet<string | undefined> = new Set(["elicitation_response", "elicitation_complete"]);

const digestOf = ({ toolName, toolInput }: DialogHook): string =>
  createHash("sha256")
    .update(JSON.stringify([toolName, toolInput ?? null]))
    .digest("hex");

const MCP_TOOL = "mcp__";

/** Whether both can be on record for one agent. */
const standsBeside = (dialog: OpenDialog, opened: OpenDialog): boolean =>
  (dialog.kind === "permission" && opened.kind === "form") || (dialog.kind === "form" && opened.kind === "permission");

const ownedBy = (agentId: string | undefined): { agentId?: string } => (agentId ? { agentId } : {});

function openedBy(open: readonly OpenDialog[], hook: DialogHook): OpenDialog | null {
  const { event, at, agentId, toolName, toolUseId } = hook;
  if (event === "PreToolUse" && toolName === ASK_QUESTION_TOOL && toolUseId) return { kind: "question", at, ...ownedBy(agentId), toolUseId };
  const kept = nextHookEvent(undefined, event, hook.notificationType);
  const notified = event === "Notification" && (kept === event || kept === FORM_OPEN_EVENT);
  // A question raises a permission request of its own, for the same dialog. Codex's request arrives as a
  // Notification that names its call (codex-hook.ts).
  if ((event === PERMISSION_REQUEST_EVENT || notified) && toolName && toolName !== ASK_QUESTION_TOOL)
    return { kind: "permission", at, ...ownedBy(agentId), call: digestOf(hook) };
  // Claude's names none. It may be about a dialog already here, and unless it says whose it is, or is a form an
  // MCP server asks for, that can be any agent's.
  const isForm = hook.notificationType === ELICITATION;
  const saysWhose = Boolean(agentId) || isForm;
  const known = saysWhose ? open.some((dialog) => dialog.agentId === (agentId || undefined) && !(isForm && dialog.kind === "permission")) : open.length > 0;
  return notified && !toolName && !known ? { kind: isForm ? "form" : "permission", at, ...ownedBy(agentId) } : null;
}

// A prompt taken or a conversation changed: the input box is back, so nothing is on screen for any agent.
const endsEveryDialog = ({ event, source }: DialogHook): boolean => event === "UserPromptSubmit" || (event === "SessionStart" && source !== "compact");

function endedBy(dialog: OpenDialog, hook: DialogHook): boolean {
  if (hook.at < dialog.at) return false;
  if (endsEveryDialog(hook)) return true;
  if (dialog.agentId !== (hook.agentId || undefined) || hook.event === PERMISSION_REQUEST_EVENT) return false;
  if (hook.event === "Notification") return dialog.kind === "form" && ENDS_ELICITATION.has(hook.notificationType);
  if (dialog.kind === "question") return ENDS_TURN.has(hook.event) || (ENDS_CALL.has(hook.event) && hook.toolUseId === dialog.toolUseId);
  // Calls run side by side: another one finishing says nothing about the one that waits. A form names no call,
  // but only an MCP tool's asks for one.
  if (dialog.kind === "form" && ENDS_CALL.has(hook.event)) return hook.toolName?.startsWith(MCP_TOOL) === true;
  return !ENDS_CALL.has(hook.event) || dialog.call === undefined || dialog.call === digestOf(hook);
}

/** `open` itself when the hook changes nothing. */
export function nextOpenDialogs(open: readonly OpenDialog[], hook: DialogHook): readonly OpenDialog[] {
  // A process other than the cell's own agent posts these too (conversation-hook.ts).
  if (!speaksForConversation(hook.event, hook.source)) return open;
  const opened = openedBy(open, hook);
  if (opened) return [...open.filter((dialog) => dialog.agentId !== opened.agentId || standsBeside(dialog, opened)), opened];
  const left = open.filter((dialog) => !endedBy(dialog, hook));
  if (left.length === open.length) return open;
  return left.length === 0 ? NONE : left;
}

const optionalText = (value: unknown): boolean => value === undefined || typeof value === "string";

const isOpenDialog = (value: unknown): value is OpenDialog =>
  isRecord(value) &&
  (value.kind === "question" || value.kind === "permission" || value.kind === "form") &&
  typeof value.at === "number" &&
  [value.agentId, value.toolUseId, value.call].every(optionalText);

/** The dialogs in a persisted activity record. */
export const readOpenDialogs = (value: unknown): readonly OpenDialog[] => (isUnknownArray(value) ? value.filter(isOpenDialog) : NONE);
