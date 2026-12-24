// The sessions startIssueSession and requestReview started, kept running with no browser open for as long as they are at
// work (#4310).
import { keepForWork } from "../session/kept-for-work.js";
import type { IssueSession } from "./issueSessions.js";
import { isAwaitedReviewer, type ReviewLoop } from "./reviewLoop.js";

export interface IssueWork {
  sessions: ReadonlyMap<string, IssueSession>;
  loops: ReadonlyMap<string, ReviewLoop>;
  isRunning: (session: string) => boolean;
}

export const keepIssueWork = ({ sessions, loops, isRunning }: IssueWork): void =>
  keepForWork("issue-work", (session) => sessions.get(session)?.finished === null || isAwaitedReviewer(loops.values(), session, isRunning));
