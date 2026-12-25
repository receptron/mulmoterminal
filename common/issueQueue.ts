// The issues this server works off on its own (#4308), as it saves them and as the page shows them.
import { FULL_GUI_MCP_AGENTS, type FullGuiMcpAgent } from "./guiMcpAgents.js";
import { isRecord } from "./isRecord.js";
import { isIssueNumber } from "./prPhase.js";
import { githubRepoName, isRepoEntry } from "./repoEntry.js";

const STATES = ["queued", "starting", "running", "held", "done"] as const;
export type QueuedIssueState = (typeof STATES)[number];

/** Why an issue waits for the user to say what becomes of it. */
const HELD_REASONS = ["outsider", "start-failed", "server-stopped", "closed-unmerged", "session-ended"] as const;
export type HeldReason = (typeof HELD_REASONS)[number];

/** The implementer at work on it, or the last one that was. */
export interface IssueRun {
  session: string;
  /** The session that started it with startIssueSession; null when the queue did. */
  parent: string | null;
  worktree: string;
  branch: string;
  startedAtMs: number;
  /** Its first prompt was sent. The server sends it a while after the start, and one that stops before leaves an agent that
   *  waits at an empty prompt. */
  isAssigned: boolean;
}

export interface QueuedIssue {
  repo: string;
  issue: number;
  /** As its author wrote it: for the user's eyes, told to no agent. Null when it is not known. */
  title: string | null;
  agent: FullGuiMcpAgent;
  /** The issue whose work it came out of, as `owner/repo#12`; null when the user asked for it. */
  from: string | null;
  queuedAtMs: number;
  /** The user let it start though somebody outside the repository wrote it. */
  isApproved: boolean;
  state: QueuedIssueState;
  /** When work on it first began: an issue written after that can have come out of it. */
  beganAtMs: number | null;
  /** Starts in a row that failed. */
  failedStarts: number;
  run: IssueRun | null;
  held: HeldReason | null;
  /** What was reported with the last failure, for a reader. */
  detail: string | null;
}

/** What the user can say of one that needs them, on the page. */
export type IssueDecision = "start" | "drop" | "seen";

/** Those that were never worked on, or not far: the queue can start them once the user says so. The others have a
 *  session with their work in it, which the user opens. */
const CAN_START: readonly (HeldReason | null)[] = ["outsider", "start-failed", "server-stopped"];
export const canStartHeld = ({ held }: Pick<QueuedIssue, "held">): boolean => CAN_START.includes(held);

/** Which state of the issue the user decided on, so that a decision made on an old one changes nothing: all that its card shows,
 *  and which stay in the queue and which run that was. */
export const revisionOf = ({ queuedAtMs, state, held, title, agent, from, detail, run }: QueuedIssue): string =>
  JSON.stringify([queuedAtMs, state, held, title, agent, from, detail, run?.session ?? null]);

export interface SaidOfIssue {
  repo: string;
  issue: number;
  revision: string;
}

/** What an implementer left to go on with. `open` names the session that runs it, or the one that it goes on as. */
export type ImplementerConversation = { state: "open"; id: string; isAttached: boolean } | { state: "missing" } | { state: "gone" };
export const isImplementerConversation = (value: unknown): value is ImplementerConversation =>
  isRecord(value) &&
  (value.state === "missing" || value.state === "gone" || (value.state === "open" && typeof value.id === "string" && typeof value.isAttached === "boolean"));

/** Only the user moves it on: it is held, or something about the one at work has to be looked at. */
export const needsUser = ({ state, detail }: Pick<QueuedIssue, "state" | "detail">): boolean => state === "held" || (state === "running" && detail !== null);

/** The last of the detail of one at work whose first prompt may not have been sent. */
export const PROMPT_UNSURE = "It is not certain that the implementer had its first prompt. Look at its cell.";
export const isPromptUnsure = ({ detail }: Pick<QueuedIssue, "detail">): boolean => detail?.endsWith(PROMPT_UNSURE) === true;
/** What else there is to say of it. */
export const withoutPromptUnsure = ({ detail }: Pick<QueuedIssue, "detail">): string | null => detail?.replace(PROMPT_UNSURE, "").trim() || null;

/** By `owner/repo`, which GitHub takes in any case. */
export const issueKey = ({ repo, issue }: { repo: string; issue: number }): string => `${repo.toLowerCase()}#${issue}`;

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.some((one) => one === value);
const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value !== "";
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
/** Of failed starts, or of milliseconds. */
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isIssueRun = (value: unknown): value is IssueRun =>
  isRecord(value) &&
  typeof value.session === "string" &&
  isTextOrNull(value.parent) &&
  typeof value.worktree === "string" &&
  // Its pull request is looked for by it: one without could never be found to be done.
  isNonEmptyString(value.branch) &&
  isCount(value.startedAtMs) &&
  typeof value.isAssigned === "boolean";

/** An issue that could not be started so many times in a row is held. */
export const MAX_FAILED_STARTS = 3;

const BEFORE_WORK: readonly unknown[] = ["queued", "outsider", "start-failed"];
const AFTER_IT_BEGAN: readonly unknown[] = ["running", "closed-unmerged", "session-ended"];

/** What an issue stands at goes with whether work on it has begun: as the server writes it, and in no other way. */
const isWhole = ({ state, run, held, beganAtMs, failedStarts }: Record<string, unknown>): boolean => {
  if ((state === "held") !== (held !== null)) return false;
  const maxFailed = state === "queued" ? MAX_FAILED_STARTS - 1 : MAX_FAILED_STARTS;
  if (!isCount(failedStarts) || failedStarts > maxFailed) return false;
  const standsAt = held ?? state;
  if (BEFORE_WORK.includes(standsAt)) return run === null && beganAtMs === null;
  return !AFTER_IT_BEGAN.includes(standsAt) || (run !== null && beganAtMs !== null);
};

export const isQueuedIssue = (value: unknown): value is QueuedIssue =>
  isRecord(value) &&
  typeof value.repo === "string" &&
  isRepoEntry(value.repo) &&
  githubRepoName(value.repo) === value.repo &&
  isIssueNumber(value.issue) &&
  isTextOrNull(value.title) &&
  isOneOf(FULL_GUI_MCP_AGENTS, value.agent) &&
  isTextOrNull(value.from) &&
  isCount(value.queuedAtMs) &&
  typeof value.isApproved === "boolean" &&
  isOneOf(STATES, value.state) &&
  (value.beganAtMs === null || isCount(value.beganAtMs)) &&
  (value.run === null || isIssueRun(value.run)) &&
  (value.held === null || isOneOf(HELD_REASONS, value.held)) &&
  isTextOrNull(value.detail) &&
  isWhole(value);
