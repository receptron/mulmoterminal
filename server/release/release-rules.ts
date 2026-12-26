// When the next release of a repository is prepared (#4365), decided from what GitHub says and from the last time it was
// prepared here. No input or output of its own.
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import type { ReleaseSettings } from "../../common/releaseSettings.js";

export interface ReleaseFacts {
  /** This login may push there. */
  mayPush: boolean;
  /** The newest tag that names a version. */
  tag: { name: string; atMs: number } | null;
  /** When the newest release was published on GitHub: the last thing a release does. */
  publishedAtMs: number | null;
  /** When each pull request was merged into the default branch, without the one that was tagged. The newest ones only. */
  mergedAtMs: number[];
  /** The newest pull request that prepares a release, from the one branch that is used for it. */
  prep: { state: "OPEN" | "MERGED" | "CLOSED"; createdAtMs: number; closedAtMs: number | null } | null;
}

/** A release that was begun here, over all the sessions that worked on it. */
export interface ReleaseRun {
  repo: string;
  session: string;
  startedAtMs: number;
  /** Sessions started for it so far, and when the last one was. */
  tries: number;
  triedAtMs: number;
  /** Its agent has said that it took the task. */
  isAssigned: boolean;
  /** Its session is being closed to make way for the next: that is not the user closing it. */
  isReplacing: boolean;
  /** From when on changes count for the next release. Null while this one is not over. */
  overAtMs: number | null;
}

export interface ReleaseState {
  facts: ReleaseFacts;
  settings: ReleaseSettings;
  run: ReleaseRun | null;
  isRunning: boolean;
  /** The user closed its session. */
  isClosed: boolean;
  /** The issue queue has work on the repository. */
  isQueueBusy: boolean;
  nowMs: number;
}

export type ReleaseStep = "wait" | "start" | "goOn";

const DAY_MS = 24 * 60 * 60 * 1000;
/** After so many sessions in a row there is one a day: one may be waiting at a login. */
export const MAX_RELEASE_TRIES = 3;
/** A queue that never empties holds a release up only until this many times the changes have gathered. */
const BUSY_FACTOR = 2;

type Watched = Pick<ReleaseState, "facts" | "isClosed" | "nowMs">;

/** From when on changes count for the next release, or null while there is something left to do for this one. */
export function releaseOverAtMs(run: ReleaseRun, { facts, isClosed, nowMs }: Watched): number | null {
  if (run.overAtMs !== null) return run.overAtMs;
  const isLater = (atMs: number | null | undefined): boolean => typeof atMs === "number" && atMs >= run.startedAtMs;
  if (isClosed && !run.isReplacing) return nowMs;
  const { prep } = facts;
  // An open one is still to be decided on, whatever else was released meanwhile.
  if (prep?.state === "OPEN") return null;
  const decidedAtMs = isLater(prep?.closedAtMs) ? (prep?.closedAtMs ?? null) : null;
  if (prep?.state === "CLOSED" && decidedAtMs !== null) return decidedAtMs;
  // One published before this one was merged is another. The tag says from when on changes count.
  if ((facts.publishedAtMs ?? 0) >= (decidedAtMs ?? run.startedAtMs)) return run.startedAtMs;
  // A tag alone is one made by hand, unless this release was merged.
  return decidedAtMs === null && isLater(facts.tag?.atMs) ? run.startedAtMs : null;
}

function isDue({ facts, settings, isQueueBusy, nowMs }: ReleaseState, overAtMs: number): boolean {
  const sinceMs = Math.max(facts.tag?.atMs ?? facts.publishedAtMs ?? 0, overAtMs);
  const changes = facts.mergedAtMs.filter((atMs) => atMs > sinceMs).length;
  if (changes === 0 || (isQueueBusy && changes < settings.afterPrs * BUSY_FACTOR)) return false;
  // One that never had a release has no day to count from.
  return changes >= settings.afterPrs || (sinceMs > 0 && nowMs - sinceMs >= settings.afterDays * DAY_MS);
}

export function releaseStep(state: ReleaseState): ReleaseStep {
  const { facts, run, isRunning, nowMs } = state;
  if (!facts.mayPush) return "wait";
  const overAtMs = run === null ? 0 : releaseOverAtMs(run, state);
  if (run !== null && overAtMs === null) {
    const mayTry = run.tries < MAX_RELEASE_TRIES || nowMs - run.triedAtMs >= DAY_MS;
    return !isRunning && mayTry ? "goOn" : "wait";
  }
  // The user closed the cell and left the pull request open: the next session takes it up.
  const isOurs = run !== null && facts.prep !== null && facts.prep.createdAtMs >= run.startedAtMs;
  const isElsewhere = facts.prep?.state === "OPEN" && !isOurs;
  return !isElsewhere && isDue(state, overAtMs ?? 0) ? "start" : "wait";
}

/** The record of a release that is begun. One that takes up the open pull request of the last goes by when that was begun. */
export function begunRun(repo: string, session: string, { facts, run, nowMs }: ReleaseState): ReleaseRun {
  const startedAtMs = run !== null && facts.prep?.state === "OPEN" ? run.startedAtMs : nowMs;
  return { repo, session, startedAtMs, tries: 1, triedAtMs: nowMs, isAssigned: false, isReplacing: false, overAtMs: null };
}

export const nextTry = (run: ReleaseRun, session: string, nowMs: number): ReleaseRun => {
  const tries = run.tries + 1;
  return { ...run, session, tries, triedAtMs: nowMs, isAssigned: false, isReplacing: false };
};

const isRun = (value: unknown): value is ReleaseRun =>
  isRecord(value) &&
  typeof value.repo === "string" &&
  typeof value.session === "string" &&
  typeof value.startedAtMs === "number" &&
  typeof value.tries === "number" &&
  typeof value.triedAtMs === "number" &&
  typeof value.isAssigned === "boolean" &&
  typeof value.isReplacing === "boolean" &&
  (value.overAtMs === null || typeof value.overAtMs === "number");

export const isSavedRuns = (saved: unknown): saved is ReleaseRun[] => isUnknownArray(saved) && saved.every(isRun);

export const runKey = (repo: string): string => repo.toLowerCase();

export const restoredRuns = (saved: unknown): Map<string, ReleaseRun> => new Map(isSavedRuns(saved) ? saved.map((run) => [runKey(run.repo), run]) : []);
