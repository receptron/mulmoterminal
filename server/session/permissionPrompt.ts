import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../common/isRecord.js";
import type { RecordedCall } from "../../common/askQuestion.js";

// A Claude permission dialog ("Do you want to proceed? ❯ 1. Yes … 4. No"), answered from the phone
// (#4027). Pure: the hook route records the ask, the host reads the screen, and this decides.
//
// Measured against claude 2.1.346: PermissionRequest arrives ~0.5s after the PreToolUse of the call
// it is about, carrying that call's tool_name and tool_input but NOT its tool_use_id. Approval closes
// the call with PostToolUse; a denial or Esc sends no hook at all, which is why the screen, read right
// before typing, is what says the dialog is still there.

export const PERMISSION_REQUEST_EVENT = "PermissionRequest";

/** What a PermissionRequest hook said, kept until the next hook moves the session on. */
export interface PermissionAsk {
  toolName: string;
  toolInput: unknown;
}

/** The dialog as the phone is shown it. Every field is always present — this crosses Firestore. */
export interface PermissionPrompt {
  sessionId: string;
  toolUseId: string;
  toolName: string;
  summary: string;
}

// The phone card's preview. Longer ones end in an ellipsis, so a cut is never mistaken for the whole
// command; the full one stays on the host's screen.
const SUMMARY_MAX_CHARS = 300;
const ELLIPSIS = "…";

const SUMMARY_FIELDS = ["command", "file_path", "notebook_path", "url", "pattern", "path"];

/** The one field that says what the call will touch, or "" when none of the known ones is there. */
export const permissionSummaryOf = (toolInput: unknown): string => {
  if (!isRecord(toolInput)) return "";
  const field = SUMMARY_FIELDS.find((name) => typeof toolInput[name] === "string" && toolInput[name] !== "");
  const value = field ? toolInput[field] : "";
  if (typeof value !== "string") return "";
  return value.length > SUMMARY_MAX_CHARS ? value.slice(0, SUMMARY_MAX_CHARS - ELLIPSIS.length) + ELLIPSIS : value;
};

// The LAST call, like openQuestionOf: a session stopped on a dialog runs nothing else, so a later
// call is proof the dialog is over. The ask names no tool_use_id, so it is paired by tool and input —
// and a mismatch offers nothing rather than guessing which call it meant.
export const openPermissionOf = (calls: readonly RecordedCall[], ask: PermissionAsk | undefined, sessionId: string): PermissionPrompt | null => {
  const last = calls[calls.length - 1];
  if (!ask || !last?.toolUseId || last.status !== "running") return null;
  if (last.toolName !== ask.toolName || !isDeepStrictEqual(last.toolInput, ask.toolInput)) return null;
  return { sessionId, toolUseId: last.toolUseId, toolName: ask.toolName, summary: permissionSummaryOf(ask.toolInput) };
};

// Read after the caret is taken off, so the pattern itself needs no optional prefix. Only the carets
// claude 2.1.346 was measured drawing: a glyph nobody has seen is not one to type into.
const CARET = /^[❯›]/u;
const OPTION_ROW = /^(?<number>[1-9])\.\s(?<label>.+)$/u;
// How many lines one option may take: a long label (the "always allow access to <path>" row) wraps.
const SAME_MENU_GAP = 3;
/** What a permission dialog's typing watch is recorded under: its hook carries no tool_use_id. */
export const PERMISSION_DIALOG = "permission-dialog";

const HINT_END = "esc to cancel";
const HINT_START = "tab to amend";
// The rows claude 2.1.346 draws, as measured: "Yes"; then rows that each widen the approval
// ("Yes, and always allow …", "Yes, allow all edits …", "Yes, and switch to auto mode …"); then the
// denial, "No" or "No, and tell Claude what to do differently (esc)".
const FIRST_LABEL = "Yes";
const WIDER_YES = "Yes, ";
const DENIAL_WITH_REASON = "No, and tell Claude";

// The rule is the measured dialog's GRAMMAR, not a list of what a dialog is not: every unlisted
// shape is refused. It deliberately refuses some real dialogs too (a future version's new row or
// hint) — those fail closed, answered at the PC, which is the side a wrong digit cannot be on.

interface Row {
  index: number;
  number: number;
  label: string;
  selected: boolean;
  /** Where the label starts: a wrapped line of it is indented at least this far. */
  labelColumn: number;
}

const rowOf = (line: string, index: number): Row | null => {
  const trimmed = line.trim();
  const match = OPTION_ROW.exec(trimmed.replace(CARET, "").trim());
  const label = match?.groups?.label?.trim() ?? "";
  if (!match || !label) return null;
  return { index, number: Number(match.groups?.number), label, selected: CARET.test(trimmed), labelColumn: line.trimEnd().length - label.length };
};

const isPromptLine = (line: string): boolean => CARET.test(line.trim());

const isDenial = (label: string): boolean => label === "No" || label.startsWith(DENIAL_WITH_REASON);

// The hint the dialog draws under its rows, as measured: "tab to amend · … · esc to cancel", or the
// bare "Esc to cancel". Anything else under the menu is output that came after it.
const isHintLine = (line: string): boolean => {
  const lower = line.trim().toLowerCase();
  return lower === HINT_END || (lower.startsWith(HINT_START) && lower.endsWith(HINT_END));
};

// The last option row, provided everything under it is blank but for at most one hint line.
const lastRowIndex = (lines: readonly string[]): number => {
  const index = lines.findLastIndex((line, at) => rowOf(line, at) !== null);
  if (index < 0) return -1;
  const below = lines.slice(index + 1).filter((line) => line.trim() !== "");
  if (below.length > 1 || !below.every(isHintLine)) return -1;
  return index;
};

const indentOf = (line: string): number => line.length - line.trimStart().length;

// Lines between two rows are the upper row's label wrapping: indented under it, and only under a
// "Yes, …" row — the one row that names a path or a mode, and so the only one long enough to wrap.
const wrapsRow = (row: Row, between: readonly string[]): boolean =>
  between.length === 0 || (row.label.startsWith(WIDER_YES) && between.every((line) => line.trim() !== "" && indentOf(line) >= row.labelColumn));

// The rows above the last one, each exactly one lower, separated only by the upper row's wrap lines.
const climb = (lines: readonly string[], at: number, menu: readonly Row[], between: readonly string[]): readonly Row[] => {
  const top = menu[0];
  if (!top || top.number === 1) return menu;
  if (at < 0) return [];
  const line = lines[at] ?? "";
  const row = rowOf(line, at);
  if (row) return row.number === top.number - 1 && wrapsRow(row, between) ? climb(lines, at - 1, [row, ...menu], []) : [];
  if (isPromptLine(line) || between.length + 1 >= SAME_MENU_GAP) return [];
  return climb(lines, at - 1, menu, [line, ...between]);
};

const menuEndingAt = (lines: readonly string[], lastIndex: number): readonly Row[] => {
  const last = rowOf(lines[lastIndex] ?? "", lastIndex);
  return last ? climb(lines, lastIndex - 1, [last], []) : [];
};

const isPermissionMenu = (menu: readonly Row[]): boolean =>
  menu.length >= 2 &&
  menu[0]?.label === FIRST_LABEL &&
  menu.slice(1, -1).every((row) => row.label.startsWith(WIDER_YES)) &&
  isDenial(menu[menu.length - 1]?.label ?? "") &&
  menu.filter((row) => row.selected).length === 1;

/**
 * The digit to press for Yes (`allow`) or No on the permission dialog the screen ends in, or null
 * when the screen does not end in one. A digit commits its row at once, so one keystroke is the
 * whole answer and no Enter can land on whatever replaced the dialog.
 */
export const permissionKeyFor = (screen: string, allow: boolean): string | null => {
  const lines = screen.split("\n");
  const lastIndex = lastRowIndex(lines);
  if (lastIndex < 0) return null;
  const menu = menuEndingAt(lines, lastIndex);
  if (!isPermissionMenu(menu)) return null;
  return String(allow ? 1 : menu[menu.length - 1]?.number);
};
