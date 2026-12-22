import type { AloneFigures, CiFigures, ToStart } from "./ci.mjs";
import type { PullRequest, Segment, Turn } from "./turns.mjs";

export interface Window {
  since: number;
  until: number;
}
export interface TurnFigures {
  hours: number;
  share: number | null;
  wallClockHours: number;
  hoursInGapsOver4h: number;
}
export interface Waiting {
  openHours: number;
  byTurn: Record<Turn, TurnFigures>;
}
export interface AroundFeatures {
  features: number;
  withFixInWeekAfter: number;
  withFixInWeekBefore: number;
}
interface Bucket {
  from: number;
  to: number | null;
  prs: number;
  medianHours: number;
  p90Hours: number;
}
export interface Figures {
  prs: { measured: number; merged: number; byBotsLeftOut: number; cutShort: number; toleratedChecks: string[] };
  waiting: Waiting;
  waitingOfMerged: Waiting;
  openNow: { number: number; title: string; turn: Turn; login: string | null; waitingHours: number; openHours: number }[];
  heldBy: { login: string | null; turn: Turn; prs: number; hours: number; medianWaitHours: number; p90WaitHours: number }[];
  concentration: {
    slowestTenthPrs: number;
    shareOfOpenTime: number | null;
    slowest: { number: number; title: string; hours: number; byTurn: Partial<Record<Turn, number>> }[];
  };
  bySize: Bucket[];
  byCommitsAfterOpen: Bucket[];
  /** Of the runs that ended, those GitHub gives no start for. What they took is in no figure. */
  checkRuns: { ended: number; withoutStart: number };
  checks: ({
    name: string;
    runs: number;
    failureShare: number | null;
    /** Null when no run of it has a start, as are its hours alone. */
    finishedLast: number | null;
    medianMinutes: number | null;
    p90Minutes: number | null;
  } & { [K in keyof AloneFigures]: number | null } & ToStart)[];
  ci: CiFigures;
  openToMerge: { prs: number; medianHours: number; p90Hours: number };
  bugs: {
    fixPrs: number;
    fixShare: number | null;
    titlePrefixes: { prefix: string | null; prs: number }[];
    aroundFeatures: AroundFeatures;
    files: { file: string; prs: number; fixPrs: number; share: number | null; atLeast: number; examples: number[] }[];
  };
}
/** The measured PRs with their turns, as `figuresFrom` takes them. */
export interface Measured {
  people: PullRequest[];
  turns: { pr: PullRequest; segments: Segment[]; current: Segment | null; openMs: number }[];
  tolerated: Set<string>;
  bots: number;
}
export function measure(prs: readonly PullRequest[], window: Window): Measured;
export function figuresFrom(measured: Measured, window: Window): Figures;
export function isFeature(pr: PullRequest): boolean;
export function isFix(pr: PullRequest): boolean;
export function codeFiles(pr: PullRequest): string[];
export function toleratedChecks(prs: readonly PullRequest[]): Set<string>;
export function wilsonLow(part: number, whole: number): number;
export function fixesAroundFeatures(merged: readonly PullRequest[], window: Window): AroundFeatures;
export function figuresOf(prs: readonly PullRequest[], window: Window): Figures;
