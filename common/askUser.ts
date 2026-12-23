// A question an agent puts to the user with what is needed to answer it (#4229): the `askUser` tool's
// arguments, what the Overview is served of it, and the message the answer becomes.
import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";
import { sanitizeTerminalLines } from "./terminalLines.js";

/** Says that the questions, or the state of one, have changed. */
export const ASKED_CHANNEL = "asked";

export interface AskOption {
  label: string;
  /** What choosing it leads to. */
  consequence: string;
}

export interface AskFigure {
  mermaid: string;
  /** What the figure says, in words: read in its place when it cannot be drawn. */
  caption: string;
}

export interface AskRequest {
  decision: string;
  background: string;
  options: AskOption[];
  /** Index into `options`. */
  recommended: number;
  reason: string;
  figure: AskFigure | null;
}

/** `unknown`: a send began and nobody saw it end, so the answer may be in the terminal already. */
export const ASK_STATUSES = ["open", "sending", "undelivered", "unknown"] as const;
export type AskStatus = (typeof ASK_STATUSES)[number];

export interface AskedQuestion extends AskRequest {
  id: string;
  session: string;
  askedAtMs: number;
  status: AskStatus;
  /** How many answers have been tried. An answer names the number its user saw, and is refused once another was tried. */
  attempts: number;
  /** The conversation that asked, among those the session has had. Absent for its first. */
  conversation?: number | undefined;
}

/** Why an answer did not go: it was not typed, it may have been, the question is not the open one, another is being
 *  sent, or it could not be saved. */
export const ASK_FAILURES = ["undelivered", "unknown", "gone", "sending", "unsaved"] as const;
export type AskFailure = (typeof ASK_FAILURES)[number];
export const isAskFailure = (value: unknown): value is AskFailure => ASK_FAILURES.some((failure) => failure === value);

export type AskAnswer = { option: number } | { words: string };

export const MIN_ASK_OPTIONS = 2;
export const MAX_ASK_OPTIONS = 6;
export const ASK_LIMITS = { decision: 300, background: 3000, label: 120, consequence: 600, reason: 1000, mermaid: 6000, caption: 600, words: 8000 } as const;

type Limited = keyof typeof ASK_LIMITS;

const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
// As the terminal takes it, so that two labels which differ on the screen still differ in the answer typed back.
// Half of a surrogate pair is written there as U+FFFD, whichever half it was.
const oneLine = (value: unknown): string =>
  typeof value === "string"
    ? sanitizeTerminalLines(value)
        .replace(/\p{Surrogate}/gu, "\uFFFD")
        .replace(/\s+/g, " ")
        .trim()
    : "";
const TYPED_BACK: ReadonlySet<Limited> = new Set<Limited>(["decision", "label"]);
const textOf = (name: Limited, value: unknown): string => (TYPED_BACK.has(name) ? oneLine(value) : trimmed(value));

// Refused rather than cut: a person would decide from half a sentence without knowing it.
function textProblem(name: Limited, value: unknown): string | null {
  const text = textOf(name, value);
  if (text === "") return `askUser needs a non-empty \`${name}\`.`;
  return text.length > ASK_LIMITS[name] ? `askUser: \`${name}\` is longer than ${ASK_LIMITS[name]} characters. Say it more briefly.` : null;
}

function optionsProblem(options: unknown): string | null {
  if (!isUnknownArray(options) || options.length < MIN_ASK_OPTIONS || options.length > MAX_ASK_OPTIONS) {
    return `askUser needs ${MIN_ASK_OPTIONS} to ${MAX_ASK_OPTIONS} options.`;
  }
  const problem = options.map((option) =>
    isRecord(option)
      ? (textProblem("label", option.label) ?? textProblem("consequence", option.consequence))
      : "Every askUser option is { label, consequence }.",
  );
  const labels = options.map((option) => (isRecord(option) ? oneLine(option.label) : ""));
  return problem.find((text) => text !== null) ?? (new Set(labels).size < labels.length ? "askUser: two options have the same label." : null);
}

function figureProblem(figure: unknown): string | null {
  if (figure === undefined || figure === null) return null;
  if (!isRecord(figure)) return "askUser: `figure` is { mermaid, caption }.";
  return textProblem("mermaid", figure.mermaid) ?? textProblem("caption", figure.caption);
}

const optionsOf = (options: unknown): AskOption[] =>
  isUnknownArray(options) ? options.filter(isRecord).map(({ label, consequence }) => ({ label: oneLine(label), consequence: trimmed(consequence) })) : [];

const figureOf = (figure: unknown): AskFigure | null => (isRecord(figure) ? { mermaid: trimmed(figure.mermaid), caption: trimmed(figure.caption) } : null);

/** `askUser`'s arguments, or the sentence saying what is wrong with them. */
export function parseAskRequest(raw: unknown): AskRequest | string {
  if (!isRecord(raw)) return "askUser takes { decision, background, options, recommended, reason, figure? }.";
  const problem =
    textProblem("decision", raw.decision) ??
    textProblem("background", raw.background) ??
    optionsProblem(raw.options) ??
    textProblem("reason", raw.reason) ??
    figureProblem(raw.figure);
  if (problem !== null) return problem;
  const options = optionsOf(raw.options);
  const recommended = options.findIndex(({ label }) => label === oneLine(raw.recommended));
  if (recommended < 0) return "askUser: `recommended` must be the label of one of the options.";
  return {
    decision: oneLine(raw.decision),
    background: trimmed(raw.background),
    options,
    recommended,
    reason: trimmed(raw.reason),
    figure: figureOf(raw.figure),
  };
}

const isOption = (value: unknown): value is AskOption => isRecord(value) && typeof value.label === "string" && typeof value.consequence === "string";
const isFigure = (value: unknown): value is AskFigure => isRecord(value) && typeof value.mermaid === "string" && typeof value.caption === "string";
const isStatus = (value: unknown): value is AskStatus => ASK_STATUSES.some((status) => status === value);

const hasQuestionTexts = (value: Record<string, unknown>): boolean =>
  ["id", "session", "decision", "background", "reason"].every((key) => typeof value[key] === "string" && value[key] !== "");

/** One question off the disk or the wire. */
export function isAskedQuestion(value: unknown): value is AskedQuestion {
  if (!isRecord(value) || !hasQuestionTexts(value) || !isStatus(value.status)) return false;
  if (!Number.isFinite(value.askedAtMs) || !Number.isInteger(value.attempts)) return false;
  const { options, recommended, conversation } = value;
  if (conversation !== undefined && typeof conversation !== "number") return false;
  if (!isUnknownArray(options) || options.length < MIN_ASK_OPTIONS || !options.every(isOption)) return false;
  return typeof recommended === "number" && options[recommended] !== undefined && (value.figure === null || isFigure(value.figure));
}

/** The body of an answer, checked against the question it is for. Null when it answers nothing. */
export function readAskAnswer(body: unknown, question: Pick<AskRequest, "options">): AskAnswer | null {
  if (!isRecord(body)) return null;
  const { option, words } = body;
  if (option !== undefined && words !== undefined) return null;
  if (typeof words === "string") return sanitizeTerminalLines(words) !== "" && words.length <= ASK_LIMITS.words ? { words } : null;
  return typeof option === "number" && question.options[option] !== undefined ? { option } : null;
}

/** What the agent reads as the user's next message. */
export function askAnswerMessage({ decision, options }: Pick<AskRequest, "decision" | "options">, answer: AskAnswer): string {
  if ("words" in answer) return `My answer to "${decision}", in my own words: ${answer.words.trim()}`;
  const chosen = options[answer.option];
  return `My answer to "${decision}": ${chosen?.label ?? ""}`;
}
