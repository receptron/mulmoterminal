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

// The dialog as claude draws it, WHOLE labels and hint lines rather than prefixes: the bash dialog
// measured on 2.1.346 (test BASH_DIALOG) and the edit dialog's rows. Every other shape is refused,
// a future version's new row or hint included; those fail closed and are answered at the PC.
const FIRST_LABEL = "Yes";
const FIXED_WIDER_YES: ReadonlySet<string> = new Set([
  "Yes, allow all edits during this session (shift+tab)",
  "Yes, and switch to auto mode · auto mode handles these prompts for you",
]);
// The one row with a variable part, and so the one row that wraps: its path, then a fixed ending.
const PATH_ROW_START = "Yes, and always allow access to ";
const PATH_ROW_END = " from this project";
const DENIALS: ReadonlySet<string> = new Set(["No", "No, and tell Claude what to do differently (esc)"]);
const HINTS: ReadonlySet<string> = new Set(["esc to cancel", "tab to amend · ctrl+x r to report unwanted prompt · esc to cancel"]);
const CARETS = /[❯›]/gu;

interface Row {
  index: number;
  number: number;
  /** The whole label, a wrapped one joined back up. */
  label: string;
  selected: boolean;
}

const rowOf = (line: string, index: number): Row | null => {
  const trimmed = line.trim();
  const match = OPTION_ROW.exec(trimmed.replace(CARET, "").trim());
  const label = match?.groups?.label?.trim() ?? "";
  if (!match || !label) return null;
  return { index, number: Number(match.groups?.number), label, selected: CARET.test(trimmed) };
};

const isPromptLine = (line: string): boolean => CARET.test(line.trim());

const isPathRow = (label: string): boolean =>
  label.startsWith(PATH_ROW_START) && label.endsWith(PATH_ROW_END) && label.length > PATH_ROW_START.length + PATH_ROW_END.length;

const isWiderYes = (label: string): boolean => FIXED_WIDER_YES.has(label) || isPathRow(label);

// The last option row, provided everything under it is blank but for at most one hint line.
const lastRowIndex = (lines: readonly string[]): number => {
  const index = lines.findLastIndex((line, at) => rowOf(line, at) !== null);
  if (index < 0) return -1;
  const below = lines.slice(index + 1).filter((line) => line.trim() !== "");
  if (below.length > 1 || !below.every((line) => HINTS.has(line.trim().toLowerCase()))) return -1;
  return index;
};

// Lines between two rows are taken as the upper row's label wrapping and joined back into it. The
// joined label must then match a row WHOLE, so output under a row reads as a label no dialog draws:
// only the path row's real wrap gets through.
const withWrap = (row: Row, between: readonly string[]): Row =>
  between.length === 0 ? row : { ...row, label: [row.label, ...between.map((line) => line.trim())].join(" ") };

// The rows above the last one, each exactly one lower, separated only by the upper row's wrap lines.
const climb = (lines: readonly string[], at: number, menu: readonly Row[], between: readonly string[]): readonly Row[] => {
  const top = menu[0];
  if (!top || top.number === 1) return menu;
  if (at < 0) return [];
  const line = lines[at] ?? "";
  const row = rowOf(line, at);
  const whole = row?.number === top.number - 1 ? withWrap(row, between) : null;
  if (row) return whole ? climb(lines, at - 1, [whole, ...menu], []) : [];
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
  menu.slice(1, -1).every((row) => isWiderYes(row.label)) &&
  DENIALS.has(menu[menu.length - 1]?.label ?? "") &&
  menu.filter((row) => row.selected).length === 1;

// One caret in everything from the menu's first row down: a second one anywhere is another prompt.
const oneCaretFrom = (lines: readonly string[], firstIndex: number): boolean => lines.slice(firstIndex).join("\n").match(CARETS)?.length === 1;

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
  if (!isPermissionMenu(menu) || !oneCaretFrom(lines, menu[0]?.index ?? 0)) return null;
  return String(allow ? 1 : menu[menu.length - 1]?.number);
};
