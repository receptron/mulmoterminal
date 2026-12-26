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
  prep: { state: "OPEN" | "MERGED" | "CLOSED"; createdAtMs: number } | null;
}

/** A release that was begun here, over all the sessions that worked on it. */
export interface ReleaseRun {
  repo: string;
  session: string;
  startedAtMs: number;
  /** Sessions started for it so far. */
  tries: number;
  /** The session was given its task. A server that stops before that leaves an agent waiting at an empty prompt. */
  isAssigned: boolean;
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
export const MAX_RELEASE_TRIES = 3;
/** A queue that never empties holds a release up only until this many times the changes have gathered. */
const BUSY_FACTOR = 2;

/** Nothing is left to do for it: it is out, or the user did not want it, which closes its pull request. */
export function isReleaseOver(run: ReleaseRun, facts: ReleaseFacts, isClosed: boolean): boolean {
  const isLater = (atMs: number | null | undefined): boolean => typeof atMs === "number" && atMs >= run.startedAtMs;
  const prep = isLater(facts.prep?.createdAtMs) ? facts.prep : null;
  if (isClosed || isLater(facts.publishedAtMs) || prep?.state === "CLOSED") return true;
  // Tagged by hand: nothing of this run led to it.
  return prep === null && isLater(facts.tag?.atMs);
}

function isDue({ facts, settings, run, isQueueBusy, nowMs }: ReleaseState): boolean {
  // What was there when the user was last asked is no reason to ask again.
  const sinceMs = Math.max(facts.tag?.atMs ?? 0, run?.startedAtMs ?? 0);
  const changes = facts.mergedAtMs.filter((atMs) => atMs > sinceMs).length;
  if (changes === 0 || (isQueueBusy && changes < settings.afterPrs * BUSY_FACTOR)) return false;
  // One that never had a release has no day to count from.
  return changes >= settings.afterPrs || (sinceMs > 0 && nowMs - sinceMs >= settings.afterDays * DAY_MS);
}

export function releaseStep(state: ReleaseState): ReleaseStep {
  const { facts, run, isRunning, isClosed } = state;
  if (!facts.mayPush) return "wait";
  if (run !== null && !isReleaseOver(run, facts, isClosed)) {
    if (isRunning) return "wait";
    if (run.tries < MAX_RELEASE_TRIES) return "goOn";
  }
  return facts.prep?.state !== "OPEN" && isDue(state) ? "start" : "wait";
}

const isRun = (value: unknown): value is ReleaseRun =>
  isRecord(value) &&
  typeof value.repo === "string" &&
  typeof value.session === "string" &&
  typeof value.startedAtMs === "number" &&
  typeof value.tries === "number" &&
  typeof value.isAssigned === "boolean";

export const isSavedRuns = (saved: unknown): saved is ReleaseRun[] => isUnknownArray(saved) && saved.every(isRun);

export const runKey = (repo: string): string => repo.toLowerCase();

export const restoredRuns = (saved: unknown): Map<string, ReleaseRun> => new Map(isSavedRuns(saved) ? saved.map((run) => [runKey(run.repo), run]) : []);
