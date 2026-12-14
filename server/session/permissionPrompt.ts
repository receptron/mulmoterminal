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

// One line on a phone card. The full command stays on the host's screen.
const SUMMARY_MAX_CHARS = 300;

const SUMMARY_FIELDS = ["command", "file_path", "notebook_path", "url", "pattern", "path"];

/** The one field that says what the call will touch, or "" when none of the known ones is there. */
export const permissionSummaryOf = (toolInput: unknown): string => {
  if (!isRecord(toolInput)) return "";
  const field = SUMMARY_FIELDS.find((name) => typeof toolInput[name] === "string" && toolInput[name] !== "");
  const value = field ? toolInput[field] : "";
  return typeof value === "string" ? value.slice(0, SUMMARY_MAX_CHARS) : "";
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

// Read after the caret is taken off, so the pattern itself needs no optional prefix.
const CARET = /^[❯›]/u;
const OPTION_ROW = /^(?<number>[1-9])\.\s(?<label>.+)$/u;
// How far apart two options of one menu may sit: a long label (the "always allow access to <path>"
// row) wraps onto the next line.
const SAME_MENU_GAP = 3;
// How far above the last line on screen the menu's final option may sit: the hint line under it
// ("tab to amend · … · esc to cancel"), with room for a version that adds one.
const TRAILING_SLACK = 3;

interface Row {
  index: number;
  number: number;
  label: string;
  selected: boolean;
}

const rowOf = (line: string, index: number): Row[] => {
  const trimmed = line.trim();
  const selected = CARET.test(trimmed);
  const match = OPTION_ROW.exec(trimmed.replace(CARET, "").trim());
  const label = match?.groups?.label?.trim() ?? "";
  return match && label ? [{ index, number: Number(match.groups?.number), label, selected }] : [];
};

const rowsOf = (lines: readonly string[]): Row[] => lines.flatMap(rowOf);

// The menu the screen ENDS in, counting down to 1 from its last row — or [] when the rows above do
// not count down without a gap, which is a numbered list in prose rather than a menu.
const trailingMenu = (lines: readonly string[]): Row[] => {
  const menu = rowsOf(lines).reduceRight<Row[]>((found, row) => {
    const [top] = found;
    if (!top) return [row];
    if (top.number === 1 || row.number !== top.number - 1 || top.index - row.index > SAME_MENU_GAP) return found;
    return [row, ...found];
  }, []);
  return menu[0]?.number === 1 ? menu : [];
};

const lastNonBlank = (lines: readonly string[]): number => lines.findLastIndex((line) => line.trim() !== "");

const isNo = (label: string): boolean => /^No\b/u.test(label);

/**
 * The digit to press for Yes (`allow`) or No on the permission dialog the screen ends in, or null
 * when the screen does not end in one. A digit commits its row at once, so one keystroke is the
 * whole answer and no Enter can land on whatever replaced the dialog.
 */
export const permissionKeyFor = (screen: string, allow: boolean): string | null => {
  const lines = screen.split("\n");
  const menu = trailingMenu(lines);
  const last = menu[menu.length - 1];
  if (!last || lastNonBlank(lines) - last.index > TRAILING_SLACK) return null;
  if (!menu.some((row) => row.selected) || menu[0]?.label !== "Yes") return null;
  const noRows = menu.filter((row) => isNo(row.label));
  const [no] = noRows;
  if (!no || noRows.length !== 1) return null;
  return String(allow ? 1 : no.number);
};
