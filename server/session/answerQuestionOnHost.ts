import { answerPermission, answerQuestion, currentPermission, isAnswered, witnessPermission } from "./answerQuestion.js";
import { PERMISSION_DIALOG, openPermissionOf, permissionKeyFor, type PermissionAsk, type PermissionPrompt } from "./permissionPrompt.js";
import { paneTakesKeys } from "./permissionPane.js";
import { openQuestions, permissionAsks, ptys } from "./registry.js";
import type { AnswerResult } from "../../common/askQuestion.js";
import { dialogGeneration, otherWriteCount, watchedDialog, writeAnswerKey } from "./write-to-session.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { isRecord } from "../../common/isRecord.js";
import { sanitizeTerminalInput } from "../backends/remoteHost/terminalInput.js";

// Between the keystrokes that answer a dialog: it rebuilds itself between questions, so a burst
// written in one go risks arriving while it does (measured in #1679).
const QUESTION_KEY_GAP_MS = 30;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// One question's chosen indexes. Two shapes reach here because two transports do, and one of them
// cannot carry the other's: the pane POSTs JSON and sends the row as `number[]`, while the phone's
// command is a Firestore document, and Firestore cannot store an array inside an array — a
// `number[][]` is rejected outright by addDoc, so the phone wraps each row one map deep.
// Same meaning, and both are read into the same `number[]`.
const readIndexes = (row: unknown): number[] | null => {
  if (!isUnknownArray(row)) return null;
  if (!row.every((idx) => typeof idx === "number")) return null;
  return row.filter((idx): idx is number => typeof idx === "number");
};

// Exactly one wrapper deep, never more: `{ options: { options: [1] } }` is not a shape either
// client sends, and reading it would be guessing at what somebody meant.
const readRow = (row: unknown): number[] | null => {
  if (isRecord(row)) return readIndexes(row.options);
  return readIndexes(row);
};

// The picks as they arrive from a client, read rather than trusted. Only the SHAPE is decided
// here — whether the indexes fit the dialog is keysForAnswers' call, made against the questions
// the host itself recorded. A body that is not this shape is refused as bad-picks rather than
// coerced, because a coerced pick is a keystroke aimed at a row nobody chose.
const readPicks = (picks: unknown): number[][] | null => {
  if (!isUnknownArray(picks)) return null;
  const rows = picks.map(readRow);
  return rows.some((row) => row === null) ? null : rows.filter((row) => row !== null);
};

/** Whether this process saw the question open, has not heard it close, and has counted what was typed since.
 *  A turn that ends or a new prompt closes it without completing its recorded call, and a restart forgets
 *  it, so the record alone cannot say. */
export const isLiveQuestion = (sessionId: string, toolUseId: string): boolean =>
  openQuestions.get(sessionId)?.has(toolUseId) === true && watchedDialog(sessionId) === toolUseId;

/**
 * Answer a session's live AskUserQuestion dialog with the host's own PTY and tool-call history.
 * Every client goes through here — the pane beside the terminal, and the phone — so the check and
 * the keystrokes have one implementation between them. `liveOnly` is for a client whose copy of the
 * question may be old: it is then answered only while isLiveQuestion holds.
 */
export async function answerQuestionOnHost(
  sessionId: string,
  toolUseId: string,
  picks: unknown,
  callsOf: CallsOf,
  text?: unknown,
  liveOnly = false,
): Promise<AnswerResult> {
  const stillOpen = liveOnly ? isLiveQuestion : undefined;
  const deps = { callsOf, write: writeAnswerKey, otherWriteCount, dialogGeneration, watchedDialog, stillOpen, pause, gapMs: QUESTION_KEY_GAP_MS };
  // Words rather than indexes (#1693). The ONE thing a client sends that is not a number, so it is
  // sanitized to printable text first — the same rule the phone's typing has followed since #445.
  // Without it a caller could put an ESC or a bracketed-paste terminator into somebody's terminal.
  if (typeof text === "string") {
    const clean = sanitizeTerminalInput(text);
    if (!clean) return { ok: false, reason: "bad-picks" };
    return answerQuestion(deps, { sessionId, toolUseId, text: clean });
  }
  const chosen = readPicks(picks);
  if (!chosen) return { ok: false, reason: "bad-picks" };
  return answerQuestion(deps, { sessionId, toolUseId, picks: chosen });
}

/** The session's recorded tool calls — injected so this module holds no store of its own. */
export type CallsOf = Parameters<typeof answerQuestion>[0]["callsOf"];
type ScreenOf = (sessionId: string) => Promise<string>;

const permissionState = { askOf: (id: string) => permissionAsks.get(id), otherWriteCount, dialogGeneration, watchedDialog };

/** Answer a session's live permission dialog Yes or No (#4027), with this host's PTY, its record of
 *  the dialog, and its screen. `screenOf` is injected: reading a screen is the remote host's job.
 *  The key goes only through the PTY entry the answer started with: one replaced meanwhile (a
 *  reconnect re-registers the id) is another client, and the screen read was not through it. */
export const answerPermissionOnHost = (sessionId: string, toolUseId: string, allow: boolean, callsOf: CallsOf, screenOf: ScreenOf) => {
  const pty = ptys.get(sessionId);
  const takesKeys = (id: string): boolean => ptys.get(id) === pty && paneTakesKeys(id) === true;
  return answerPermission({ ...permissionState, callsOf, screenOf, takesKeys, write: writeAnswerKey }, { sessionId, toolUseId, allow });
};

/** Where the session's newest permission request stands. "gone": answered from here, or typed into and no
 *  longer on screen. "unknown": no request is recorded, or the record does not match it. */
export type PermissionStanding = "open" | "gone" | "unknown";

const stillOnScreen = async (sessionId: string, ask: PermissionAsk, screenOf: ScreenOf): Promise<boolean> => {
  try {
    return permissionKeyFor(await screenOf(sessionId), true, ask) !== null;
  } catch {
    return true;
  }
};

/** A denial and an Esc send no hook, but both are typed. So is moving the dialog's cursor, which leaves it
 *  open, so once something was typed the screen decides; one that cannot be read leaves it open. */
export const permissionStanding = async (sessionId: string, callsOf: CallsOf, screenOf: ScreenOf): Promise<PermissionStanding> => {
  const ask = permissionAsks.get(sessionId);
  const calls = await callsOf(sessionId);
  if (!ask || permissionAsks.get(sessionId) !== ask) return "unknown";
  const asked = openPermissionOf(calls, ask, sessionId);
  if (asked && isAnswered(sessionId, asked.toolUseId)) return "gone";
  const typed = watchedDialog(sessionId) === PERMISSION_DIALOG && otherWriteCount(sessionId) > 0;
  if (typed) return (await stillOnScreen(sessionId, ask, screenOf)) ? "open" : "gone";
  return asked ? "open" : "unknown";
};

/** The permission dialog to offer the phone, or null. Only one an answer would be accepted for: a
 *  denial and an Esc send no hook, so it must still be on screen, and it must not have been answered
 *  from here, typed into, or replaced — judged again after the screen is read, as the answer is.
 *  A pane that cannot be read right now (a tmux mode, a failed capture) throws, so the phone
 *  retries instead of reading "no dialog"; a dialog that changed during the read is null, and so is
 *  one whose PTY went away or was replaced meanwhile (its client is no longer the one that read). */
export const openPermissionOnHost = async (sessionId: string, callsOf: CallsOf, screenOf: ScreenOf): Promise<PermissionPrompt | null> => {
  const witness = witnessPermission(permissionState, sessionId);
  const pty = ptys.get(sessionId);
  const first = currentPermission(permissionState, sessionId, witness, await callsOf(sessionId));
  if (!first || !witness.ask) return null;
  const onScreen = permissionKeyFor(await screenOf(sessionId), true, witness.ask) !== null;
  const after = currentPermission(permissionState, sessionId, witness, await callsOf(sessionId));
  return onScreen && after?.toolUseId === first.toolUseId && ptys.get(sessionId) === pty ? after : null;
};
