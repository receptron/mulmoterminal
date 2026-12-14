import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../common/isRecord.js";
import { lastCallOf, type RecordedCall } from "../../common/askQuestion.js";

// A Claude permission dialog ("Do you want to proceed? ❯ 1. Yes … 4. No"), answered from the phone
// (#4027). Pure: the hook route records the ask, the host reads the screen, and this decides.
//
// Measured against claude 2.1.346: PermissionRequest arrives ~0.5s after the PreToolUse of the call
// it is about, carrying that call's tool_name and tool_input but NOT its tool_use_id. Approval closes
// the call with PostToolUse; a denial or Esc sends no hook at all, which is why the screen, read right
// before typing, is what says the dialog is still there.

export const PERMISSION_REQUEST_EVENT = "PermissionRequest";

/** What a PermissionRequest hook said, kept until the asking agent's next hook (askOutlivedBy). One per session:
 *  a newer request replaces it, on the assumption that claude shows one permission dialog at a time. */
export interface PermissionAsk {
  toolName: string;
  toolInput: unknown;
  /** The subagent whose call raised the dialog; absent for the main agent. */
  agentId?: string;
}

/** Whether a hook means the agent that raised the dialog has moved past it. Only that agent's hooks
 *  count: another agent keeps running while it waits. Its own late Notification is the dialog itself. */
export const askOutlivedBy = (ask: PermissionAsk | undefined, event: string, hookAgentId: string | undefined): boolean =>
  ask !== undefined && event !== "Notification" && ask.agentId === hookAgentId;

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

// The field each answerable tool's dialog is about, chosen by tool rather than by whichever field is
// present: an edit's input carrying a stray `command` must still preview the file being edited.
const SUMMARY_FIELD: ReadonlyMap<string, string> = new Map([
  ["Bash", "command"],
  ["Edit", "file_path"],
  ["MultiEdit", "file_path"],
]);

/** What the call will touch, or "" for a tool the phone does not answer or a missing field. */
export const permissionSummaryOf = (toolName: string, toolInput: unknown): string => {
  const field = SUMMARY_FIELD.get(toolName);
  const value = field && isRecord(toolInput) ? toolInput[field] : undefined;
  if (typeof value !== "string") return "";
  return value.length > SUMMARY_MAX_CHARS ? value.slice(0, SUMMARY_MAX_CHARS - ELLIPSIS.length) + ELLIPSIS : value;
};

// The asking agent's LAST call, like openQuestionOf: an agent stopped on a dialog runs nothing else,
// so a later call of its own is proof the dialog is over. The ask names no tool_use_id, so it is
// paired by tool and input — and a mismatch offers nothing rather than guessing which call it meant.
export const openPermissionOf = (calls: readonly RecordedCall[], ask: PermissionAsk | undefined, sessionId: string): PermissionPrompt | null => {
  const last = ask && lastCallOf(calls, ask.agentId);
  if (!ask || !last?.toolUseId || last.status !== "running") return null;
  if (last.toolName !== ask.toolName || !isDeepStrictEqual(last.toolInput, ask.toolInput)) return null;
  return { sessionId, toolUseId: last.toolUseId, toolName: ask.toolName, summary: permissionSummaryOf(ask.toolName, ask.toolInput) };
};

// Only the carets claude 2.1.346 was measured drawing: a glyph nobody has seen is not one to type into.
const CARET = /^[❯›]/u;
// How many lines one option may take: a long label (the "always allow access to <path>" row) wraps.
const SAME_MENU_GAP = 3;
/** What a permission dialog's typing watch is recorded under: its hook carries no tool_use_id. */
export const PERMISSION_DIALOG = "permission-dialog";

// The dialog as claude draws it, WHOLE labels and hint lines rather than prefixes: the bash dialog
// measured on 2.1.346 (test BASH_DIALOG) and the edit dialog's rows. Every other shape is refused,
// a future version's new row or hint included; those fail closed and are answered at the PC.
const FIRST_LABEL = "Yes";
const ALL_EDITS_ROW = "Yes, allow all edits during this session (shift+tab)";
const AUTO_MODE_ROW = "Yes, and switch to auto mode · auto mode handles these prompts for you";
const FIXED_WIDER_YES: ReadonlySet<string> = new Set([ALL_EDITS_ROW, AUTO_MODE_ROW]);
// The one row with a variable part, and so the one row that wraps: its path, then a fixed ending.
const PATH_ROW_START = "Yes, and always allow access to ";
const PATH_ROW_ENDING = "from this project";
const PATH_ROW_END = ` ${PATH_ROW_ENDING}`;
const DENIALS: ReadonlySet<string> = new Set(["No", "No, and tell Claude what to do differently (esc)"]);
// Whole lines, their one-space indent included: anything else under the menu is output.
const HINTS: ReadonlySet<string> = new Set([" esc to cancel", " Esc to cancel", " tab to amend · ctrl+x r to report unwanted prompt · esc to cancel"]);
const CARETS = /[❯›]/gu;

interface Row {
  index: number;
  number: number;
  /** The whole label, a wrapped one joined back up. */
  label: string;
  selected: boolean;
}

// A row exactly as the dialog lays it out: one space, the caret or a blank, one space, the digit, a
// dot, one space, the label (" ❯ 1. Yes", "   2. No"). A row anywhere else is text that looks like
// one: output, or another prompt's menu.
const MENU_ROW = /^ (?<caret>[❯› ]) (?<number>[1-9])\. (?<label>\S.*)$/u;
// Where that layout puts the label, and so where its wrapped tail starts.
const WRAP_INDENT = "      ";

const rowOf = (line: string, index: number): Row | null => {
  const groups = MENU_ROW.exec(line.trimEnd())?.groups;
  if (!groups?.label) return null;
  return { index, number: Number(groups.number), label: groups.label, selected: groups.caret !== " " };
};

const isPromptLine = (line: string): boolean => CARET.test(line.trim());

// The path is one unbroken token: output tacked on after it, or a second ending, has spaces in it.
// A path that really contains a space fails closed with them.
const PATH_TOKEN = /^\S+$/u;
const isPathRow = (label: string): boolean =>
  label.startsWith(PATH_ROW_START) && label.endsWith(PATH_ROW_END) && PATH_TOKEN.test(label.slice(PATH_ROW_START.length, -PATH_ROW_END.length));

const isWiderYes = (label: string): boolean => FIXED_WIDER_YES.has(label) || isPathRow(label);

// The last option row, provided everything under it is blank but for at most one hint line.
const lastRowIndex = (lines: readonly string[]): number => {
  const index = lines.findLastIndex((line, at) => rowOf(line, at) !== null);
  if (index < 0) return -1;
  const below = lines.slice(index + 1).filter((line) => line.trim() !== "");
  if (below.length > 1 || !below.every((line) => HINTS.has(line.trimEnd()))) return -1;
  return index;
};

// The tail of the path row's fixed ending, carried onto the next line by whole words ("project",
// "this project", "from this project") — the one wrap measured. A long PATH that wraps is not
// accepted: its fragments cannot be told from output, so that dialog fails closed.
const isEndingTail = (text: string): boolean => PATH_ROW_ENDING.split(" ").some((_word, at, words) => words.slice(at).join(" ") === text);

// Lines between two rows: only that one wrap, on one line indented under the label of a row not yet
// complete. Anything else between rows is output, and no menu; a non-path row with a tail joined on
// matches no label, so only the path row's wrap gets through.
const withWrap = (row: Row, between: readonly string[]): Row | null => {
  if (between.length === 0) return row;
  const [tail, ...more] = between;
  // Exactly the six spaces, then the ending: any other whitespace there (a no-break space) is not
  // the dialog's layout, and trimming it away would let it pass as one.
  const text = tail?.startsWith(WRAP_INDENT) ? tail.slice(WRAP_INDENT.length).trimEnd() : "";
  if (more.length > 0 || !isEndingTail(text)) return null;
  if (row.label.endsWith(PATH_ROW_END)) return null;
  return { ...row, label: `${row.label} ${text}` };
};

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

// The two dialogs the phone answers, as measured, and nothing else: each names the call it is for,
// so the screen can be checked against the recorded ask. Any other tool, or either dialog drawn any
// other way (a wrapped or multi-line command, a path instead of a file name), fails closed and is
// answered at the PC. Enumerating the accepted shapes, rather than the rejected ones, is deliberate:
// it refuses some real dialogs so that no unlisted shape can pass.
const PROCEED_LINE = " Do you want to proceed?";
const EDIT_LINE = /^ Do you want to make this edit to (?<name>[^\s/\\]+)\?$/u;
const EDIT_TOOLS: ReadonlySet<string> = new Set(["Edit", "MultiEdit"]);
const BASH_TOOL = "Bash";

// The bash frame (test BASH_DIALOG): its heading, a description, a dashed rule, the command on ONE
// line indented one space, a dashed rule, then the question.
const BASH_HEADING = " Bash command";
const DASHED_RULE = /^╌+$/u;
const MAX_DESCRIPTION_LINES = 3;
// The narrowest rule a real frame draws is far wider than this; a shorter one is a fragment.
const MIN_RULE_CELLS = 20;
const DESCRIPTION_LINE = /^ \S/u;
const isFrameRule = (line: string): boolean => DASHED_RULE.test(line) && line.length >= MIN_RULE_CELLS;

// The description claude shows is the call's own `description`, on one line or word-wrapped onto
// up to three: anything else between the heading and the rule (a menu, a rule, other text) is not.
const showsDescription = (shown: readonly string[], description: unknown): boolean =>
  shown.length > 0 && shown.every((line) => DESCRIPTION_LINE.test(line)) && shown.map((line) => line.slice(1).trimEnd()).join(" ") === description;

const showsBashCommand = (lines: readonly string[], questionIndex: number, toolInput: unknown): boolean => {
  const command = isRecord(toolInput) ? toolInput.command : undefined;
  const description = isRecord(toolInput) ? toolInput.description : undefined;
  if (typeof command !== "string" || command === "") return false;
  const [topRule = "", shown = "", bottomRule = ""] = lines.slice(questionIndex - 3, questionIndex);
  // One frame draws both rules, so they are the same width.
  if (!isFrameRule(topRule) || bottomRule !== topRule || shown !== ` ${command}`) return false;
  const above = lines.slice(Math.max(0, questionIndex - 4 - MAX_DESCRIPTION_LINES), questionIndex - 3);
  const heading = above.lastIndexOf(BASH_HEADING);
  return heading >= 0 && showsDescription(above.slice(heading + 1), description);
};

// The edit dialog names the file by its base name alone. A backslash separates only in a Windows
// path ("C:\\…"); on POSIX it is part of a file name.
const WINDOWS_PATH = /^[A-Za-z]:\\/u;
const baseNameOf = (path: string): string => (WINDOWS_PATH.test(path) ? path.split(/[\\/]/u) : path.split("/")).pop() ?? "";
const namesFile = (name: string, toolInput: unknown): boolean => {
  const path = isRecord(toolInput) ? toolInput.file_path : undefined;
  return typeof path === "string" && baseNameOf(path) === name;
};

// The rows each dialog was seen to offer between Yes and No: bash (test BASH_DIALOG) and edit.
const fitsMiddleRow = (ask: PermissionAsk, label: string): boolean =>
  EDIT_TOOLS.has(ask.toolName) ? label === ALL_EDITS_ROW : isPathRow(label) || label === AUTO_MODE_ROW;

const isQuestionFor = (lines: readonly string[], questionIndex: number, ask: PermissionAsk): boolean => {
  const text = (lines[questionIndex] ?? "").trimEnd();
  if (EDIT_TOOLS.has(ask.toolName)) {
    const name = EDIT_LINE.exec(text)?.groups?.name;
    return name !== undefined && namesFile(name, ask.toolInput);
  }
  return ask.toolName === BASH_TOOL && text === PROCEED_LINE && showsBashCommand(lines, questionIndex, ask.toolInput);
};

const isPermissionMenu = (menu: readonly Row[]): boolean =>
  menu.length >= 2 &&
  menu[0]?.label === FIRST_LABEL &&
  menu.slice(1, -1).every((row) => isWiderYes(row.label)) &&
  new Set(menu.map((row) => (isPathRow(row.label) ? PATH_ROW_START : row.label))).size === menu.length &&
  DENIALS.has(menu[menu.length - 1]?.label ?? "") &&
  menu.filter((row) => row.selected).length === 1;

// One caret in everything from the menu's first row down: a second one anywhere is another prompt.
const oneCaretFrom = (lines: readonly string[], firstIndex: number): boolean => lines.slice(firstIndex).join("\n").match(CARETS)?.length === 1;

/**
 * The digit to press for Yes (`allow`) or No on the permission dialog the screen ends in, or null
 * when the screen does not end in one. A digit commits its row at once, so one keystroke is the
 * whole answer and no Enter can land on whatever replaced the dialog.
 */
export const permissionKeyFor = (screen: string, allow: boolean, ask: PermissionAsk): string | null => {
  const lines = screen.split("\n");
  const lastIndex = lastRowIndex(lines);
  if (lastIndex < 0) return null;
  const menu = menuEndingAt(lines, lastIndex);
  const firstIndex = menu[0]?.index ?? 0;
  if (!isPermissionMenu(menu) || !menu.slice(1, -1).every((row) => fitsMiddleRow(ask, row.label))) return null;
  if (!isQuestionFor(lines, firstIndex - 1, ask) || !oneCaretFrom(lines, firstIndex)) return null;
  return String(allow ? 1 : menu[menu.length - 1]?.number);
};
