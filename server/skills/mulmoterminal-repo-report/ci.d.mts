import type { Check, PullRequest, Segment } from "./turns.mjs";

export interface CiPiece {
  number: number;
  ms: number;
  names: string[];
  /** One of them may never have had a runner. */
  isUnsure: boolean;
}
export interface AloneFigures {
  aloneHours: number;
  alonePrs: number;
}
export interface ToStart {
  medianMinutesToStart: number | null;
  p90MinutesToStart: number | null;
}
export interface CiStretch {
  beforeStart: number;
  idle: number;
  whileRunning: number;
  other: number;
}
export interface LastCommit {
  id: string;
  at: number;
  checks: {
    name: string;
    triggered: number | null;
    start: number | null;
    end: number | null;
    result: "queued" | "unfinished" | "running" | "failed" | "passed" | "cancelled" | null;
  }[];
}
export interface CiFigures extends ToStart {
  hours: { beforeLastToFinishStarted: number; ofThatNothingRunning: number; whileLastToFinishRan: number; replacedOrUnfinished: number };
  /** Merged PRs with a check of their last commit that has a start before the merge and no end by then. */
  mergedWithUnfinishedChecks: number;
  groups: ({ name: string; checks: number } & AloneFigures)[];
  cancelled: { runs: number; minutes: number };
}
export function endedIn(check: Check, window: { since: number; until: number }): boolean;
export function endedRuns(turns: readonly { pr: PullRequest }[], window: { since: number; until: number }): Check[];
export function toStart(runs: readonly Check[]): ToStart;
export function stretchesOfCi(turns: readonly { pr: PullRequest; segments: readonly Segment[] }[]): CiStretch[];
export function lastCommitOf(pr: PullRequest): LastCommit | null;
export function groupOf(name: string): string | null;
export function piecesOfCi(turns: readonly { pr: PullRequest; segments: readonly Segment[] }[], until: number): CiPiece[];
export function aloneBy(pieces: readonly CiPiece[], keyOf: (name: string) => string): Map<string, { ms: number; prs: Set<number> }>;
