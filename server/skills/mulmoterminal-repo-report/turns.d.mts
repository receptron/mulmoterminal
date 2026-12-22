export type Turn = "draft" | "ci" | "author" | "review" | "merge";
export type EventKind = "approved" | "changes" | "comment" | "dismissed" | "ready" | "drafted" | "requested" | "unrequested" | "closed" | "reopened";
export interface Check {
  name: string;
  /** When its workflow or app was set off. Null for a status, which does not say. */
  triggered: number | null;
  start: number | null;
  end: number | null;
  failed: boolean;
  passed: boolean;
  cancelled: boolean;
  running: boolean;
  /** Not known to have begun, though `running` holds for the turn and it can have a start. */
  queued?: boolean;
  /** Ended after a past period, if at all. How is left out, so it may be a run that was cancelled before it had a runner. */
  unfinished?: boolean;
}
export interface PrEvent {
  kind: EventKind;
  at: number;
  login: string | null;
  bot: boolean;
  target: string | null;
  team: boolean;
  review: string | null;
}
export interface PullRequest {
  number: number;
  title: string;
  isDraft: boolean;
  association: string;
  size: number;
  cut: boolean;
  author: string | null;
  authorIsBot: boolean;
  mergedBy: string | null;
  createdAt: number;
  updatedAt: number;
  mergedAt: number | null;
  endAt: number | null;
  bugLabel: boolean;
  /** The tips of the branch it was merged into, before that, and of its own. */
  baseId: string;
  headId: string;
  files: string[];
  events: PrEvent[];
  commits: { id: string; at: number; checks: Check[] }[];
}
export interface Segment {
  from: number;
  to: number;
  turn: Turn;
  login: string | null;
}
export const TURNS: readonly Turn[];
export function turnsOf(pr: PullRequest, until: number, tolerated?: ReadonlySet<string>): Segment[];
