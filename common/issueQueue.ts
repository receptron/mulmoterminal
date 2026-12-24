// The issues this server works off on its own (#4308), as it saves them and as the page shows them.
import { FULL_GUI_MCP_AGENTS, type FullGuiMcpAgent } from "./guiMcpAgents.js";
import { isRecord } from "./isRecord.js";
import { isIssueNumber } from "./prPhase.js";
import { githubRepoName } from "./repoEntry.js";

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
  branch: string | null;
  startedAtMs: number;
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

/** Those that were never worked on, or not far: the queue can start them once the user says so. The others have a
 *  session with their work in it, which the user opens. */
const CAN_START: readonly (HeldReason | null)[] = ["outsider", "start-failed", "server-stopped"];
export const canStartHeld = ({ held }: Pick<QueuedIssue, "held">): boolean => CAN_START.includes(held);

/** By `owner/repo`, which GitHub takes in any case. */
export const issueKey = ({ repo, issue }: { repo: string; issue: number }): string => `${repo.toLowerCase()}#${issue}`;

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.some((one) => one === value);
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isIssueRun = (value: unknown): value is IssueRun =>
  isRecord(value) &&
  typeof value.session === "string" &&
  isTextOrNull(value.parent) &&
  typeof value.worktree === "string" &&
  isTextOrNull(value.branch) &&
  isTime(value.startedAtMs);

const isWhole = ({ state, run, held }: Record<string, unknown>): boolean => {
  if ((state === "held") !== (held !== null)) return false;
  return state === "running" ? run !== null : state === "held" || state === "done" || run === null;
};

export const isQueuedIssue = (value: unknown): value is QueuedIssue =>
  isRecord(value) &&
  typeof value.repo === "string" &&
  githubRepoName(value.repo) === value.repo &&
  isIssueNumber(value.issue) &&
  isTextOrNull(value.title) &&
  isOneOf(FULL_GUI_MCP_AGENTS, value.agent) &&
  isTextOrNull(value.from) &&
  isTime(value.queuedAtMs) &&
  typeof value.isApproved === "boolean" &&
  isOneOf(STATES, value.state) &&
  (value.beganAtMs === null || isTime(value.beganAtMs)) &&
  isTime(value.failedStarts) &&
  (value.run === null || isIssueRun(value.run)) &&
  (value.held === null || isOneOf(HELD_REASONS, value.held)) &&
  isTextOrNull(value.detail) &&
  isWhole(value);
