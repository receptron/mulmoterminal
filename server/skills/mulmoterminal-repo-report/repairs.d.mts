import type { Window } from "./figures.mjs";
import type { PullRequest } from "./turns.mjs";

export interface Writer {
  number: number;
  title: string;
  bugLabel: boolean;
  mergedAt: number;
}
export interface ReplacedLine {
  path: string;
  text: string;
  /** Null when the PR that wrote it cannot precede the repair, or there is none, as for a direct push. */
  writer: Writer | null;
}
export interface ToTrace {
  traced: PullRequest[];
  all: number;
  large: number;
  older: number;
}
export interface LineHistory {
  read: Map<number, ReplacedLine[] | null>;
  /** What the first PR that could not be read failed with. */
  problem: string | null;
}
export interface ChangedFile {
  filename: string;
  previous_filename?: string;
  changes: number;
  patch?: string;
}
export interface RepairGroup {
  number: number;
  title: string;
  mergedAt: string;
  isRepair: boolean;
  repairs: number;
  overDays: number;
  followedBy: {
    number: number;
    title: string;
    mergedAt: string;
    /** The PR whose lines it replaced: the first of the group, or an earlier repair in it. */
    after: number;
    daysLater: number;
    lines: number;
    ofLines: number;
    files: string[];
  }[];
}
export interface RepairFigures {
  repairs: number;
  largeLeftOut: number;
  olderLeftOut: number;
  unread: number;
  unreadBecause: string | null;
  replacingNothing: number;
  replacingLines: number;
  withinDays: number;
  afterRecentPr: number;
  shareAfterRecentPr: number | null;
  afterRecentRepair: number;
  shareAfterRecentRepair: number | null;
  groupsFound: number;
  groups: RepairGroup[];
}
export function isRepair(pr: Pick<PullRequest, "title" | "bugLabel">): boolean;
export function repairsToTrace(people: readonly PullRequest[], window: Window): ToTrace;
export function replacedLines(files: readonly ChangedFile[]): { path: string; lines: { at: number; text: string }[] }[] | null;
export function canPrecede(writer: Pick<Writer, "number" | "mergedAt">, repair: Pick<PullRequest, "number" | "mergedAt">): boolean;
export function repairFigures(asked: ToTrace, history: LineHistory): RepairFigures;
