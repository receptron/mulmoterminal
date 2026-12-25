// What `GET /api/overview` answers (#4225): every session stopped on the user, and how many are at work
// in each project. Both sides decide from it, so its shape and its reader live here.
import { isAskedQuestion, type AskedQuestion } from "./askUser.js";
import { isAskQuestionEvent, type AskQuestionEvent } from "./askQuestion.js";
import { isQueuedIssue, type QueuedIssue } from "./issueQueue.js";
import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";

export interface OverviewWaiting {
  session: string;
  /** The project's name, as its row in `projects` carries it. */
  project: string;
  title: string;
  /** The question on screen, or null for a dialog only the terminal can answer (a permission prompt, mostly). */
  question: AskQuestionEvent | null;
  /** False when an answer sent from here would not be typed, so its question is answered in the terminal. */
  answerable: boolean;
  /** A question put with the askUser tool (#4229), which is a row of its own beside any dialog of its session. */
  asked: AskedQuestion | null;
}

export interface OverviewProject {
  key: string;
  name: string;
  working: number;
  waiting: number;
  idle: number;
}

export interface Overview {
  waiting: OverviewWaiting[];
  projects: OverviewProject[];
  /** The issue queue (#4308), or null when it could not be read. */
  issues: QueuedIssue[] | null;
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

const isWaiting = (value: unknown): value is OverviewWaiting =>
  isRecord(value) &&
  typeof value.session === "string" &&
  typeof value.project === "string" &&
  typeof value.title === "string" &&
  typeof value.answerable === "boolean" &&
  (value.question === null || (isAskQuestionEvent(value.question) && value.question.sessionId === value.session)) &&
  (value.asked === null || (isAskedQuestion(value.asked) && value.asked.session === value.session));

const isProject = (value: unknown): value is OverviewProject =>
  isRecord(value) && typeof value.key === "string" && typeof value.name === "string" && isCount(value.working) && isCount(value.waiting) && isCount(value.idle);

const isIssues = (value: unknown): value is QueuedIssue[] | null => value === null || (isUnknownArray(value) && value.every(isQueuedIssue));

// A server from before askUser serves its rows without `asked`.
const withAsked = (row: unknown): unknown => (isRecord(row) && row.asked === undefined ? { ...row, asked: null } : row);

/** Null when the body is not one whole overview: a row dropped quietly would be a question nobody sees. */
export function readOverviewBody(body: unknown): Overview | null {
  if (!isRecord(body) || !isUnknownArray(body.waiting) || !isUnknownArray(body.projects)) return null;
  const { projects } = body;
  // A server from before the issue queue has none.
  const issues = body.issues === undefined ? [] : body.issues;
  if (!isIssues(issues)) return null;
  const waiting = body.waiting.map(withAsked);
  return waiting.every(isWaiting) && projects.every(isProject) ? { waiting: waiting.filter(isWaiting), projects: projects.filter(isProject), issues } : null;
}
