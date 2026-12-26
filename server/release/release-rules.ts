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
  /** When the newest release was published on GitHub, pre-releases aside. */
  publishedAtMs: number | null;
  /** When each pull request was merged into the default branch, without the one that was tagged. The newest ones only. */
  mergedAtMs: number[];
  /** The newest pull request that prepares a release, from the one branch that is used for it. */
  prep: ReleasePrep | null;
}

export interface ReleasePrep {
  state: "OPEN" | "MERGED" | "CLOSED";
  createdAtMs: number;
  /** When it was merged, or closed without that. */
  closedAtMs: number | null;
  /** When a release of the very commit it was merged as was published, a pre-release too: the last thing a release does. */
  releasedAtMs: number | null;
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

type Watched = Pick<ReleaseState, "facts" | "isRunning" | "isClosed" | "nowMs">;

const isSince = (run: ReleaseRun, atMs: number | null | undefined): boolean => typeof atMs === "number" && atMs >= run.startedAtMs;

/** When the pull request of this release was merged, once that is released, or closed. Null while neither is so. */
function decidedAtMs(run: ReleaseRun, { prep, publishedAtMs }: ReleaseFacts): number | null {
  if (!prep || prep.state === "OPEN") return null;
  if (prep.state === "MERGED" && isSince(run, prep.releasedAtMs)) return prep.closedAtMs ?? 0;
  if (prep.closedAtMs === null || !isSince(run, prep.closedAtMs)) return null;
  return prep.state === "CLOSED" || (publishedAtMs ?? 0) >= prep.closedAtMs ? prep.closedAtMs : null;
}

/** From when on changes count for the next release, or null while there is something left to do for this one. */
export function releaseOverAtMs(run: ReleaseRun, { facts, isRunning, isClosed, nowMs }: Watched): number | null {
  // Before a closed cell: the user also closes that of a finished release, and what was merged until then is in no release.
  const decided = decidedAtMs(run, facts);
  if (decided !== null) return decided;
  if (run.overAtMs !== null) return run.overAtMs;
  if (isClosed && !run.isReplacing) return nowMs;
  // One that is open, or merged and not released, is still to be decided on, whatever else was released meanwhile.
  if (facts.prep?.state === "OPEN" || isSince(run, facts.prep?.closedAtMs)) return null;
  // Without a pull request of its own yet, a tag or a release is somebody else's. Its session goes on, and is to ask.
  if (isRunning) return null;
  // Released by hand: the tag alone says from when on changes count.
  return isSince(run, facts.publishedAtMs) || isSince(run, facts.tag?.atMs) ? 0 : null;
}

function isDue({ facts, settings, isQueueBusy, nowMs }: ReleaseState, overAtMs: number): boolean {
  // GitHub alone tells of a "not yet" that was said to another server.
  const refusedAtMs = facts.prep?.state === "CLOSED" ? (facts.prep.closedAtMs ?? 0) : 0;
  const sinceMs = Math.max(facts.tag?.atMs ?? facts.publishedAtMs ?? 0, overAtMs, refusedAtMs);
  const changes = facts.mergedAtMs.filter((atMs) => atMs > sinceMs).length;
  if (changes === 0 || (isQueueBusy && changes < settings.afterPrs * BUSY_FACTOR)) return false;
  // One that never had a release has no day to count from.
  return changes >= settings.afterPrs || (sinceMs > 0 && nowMs - sinceMs >= settings.afterDays * DAY_MS);
}

/** The user closed the cell and left its pull request open: the next session takes it up. A later one is of somebody who prepares one by hand. */
const isLeftOpen = (prep: ReleasePrep, run: ReleaseRun | null, overAtMs: number): boolean =>
  run !== null && prep.createdAtMs >= run.startedAtMs && prep.createdAtMs <= overAtMs;

export function releaseStep(state: ReleaseState): ReleaseStep {
  const { facts, run, isRunning, nowMs } = state;
  if (!facts.mayPush) return "wait";
  const overAtMs = run === null ? 0 : releaseOverAtMs(run, state);
  if (run !== null && overAtMs === null) {
    const mayTry = run.tries < MAX_RELEASE_TRIES || nowMs - run.triedAtMs >= DAY_MS;
    return !isRunning && mayTry ? "goOn" : "wait";
  }
  const isElsewhere = facts.prep?.state === "OPEN" && !isLeftOpen(facts.prep, run, overAtMs ?? 0);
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
