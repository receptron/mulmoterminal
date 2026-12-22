import type { AloneFigures, CiFigures, ToStart } from "./ci.mjs";
import type { PullRequest, Turn } from "./turns.mjs";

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
  openNow: { number: number; turn: Turn; login: string | null; waitingHours: number; openHours: number }[];
  heldBy: { login: string | null; turn: Turn; prs: number; hours: number; medianWaitHours: number; p90WaitHours: number }[];
  concentration: { slowestTenthPrs: number; shareOfOpenTime: number | null; slowest: { number: number; title: string; hours: number }[] };
  bySize: Bucket[];
  byCommitsAfterOpen: Bucket[];
  checks: ({ name: string; runs: number; failureShare: number | null; finishedLast: number; medianMinutes: number | null } & AloneFigures & ToStart)[];
  ci: CiFigures;
  openToMerge: { prs: number; medianHours: number; p90Hours: number };
  bugs: {
    fixPrs: number;
    fixShare: number | null;
    titlePrefixes: { prefix: string | null; prs: number }[];
    aroundFeatures: AroundFeatures;
    files: { file: string; prs: number; fixPrs: number; atLeast: number; examples: number[] }[];
  };
}
export function isFix(pr: PullRequest): boolean;
export function codeFiles(pr: PullRequest): string[];
export function toleratedChecks(prs: readonly PullRequest[]): Set<string>;
export function wilsonLow(part: number, whole: number): number;
export function fixesAroundFeatures(merged: readonly PullRequest[], window: Window): AroundFeatures;
export function figuresOf(prs: readonly PullRequest[], window: Window): Figures;
