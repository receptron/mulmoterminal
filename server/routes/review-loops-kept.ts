// The review loops of this server, kept over its restart (#4308): both agents go on in tmux meanwhile, and the author
// waits for a line that only the server can type.
import { isRecord } from "../../common/isRecord.js";
import { MAX_REQUIRED_LGTM, MAX_REVIEW_ROUNDS, isReviewSkillName, REVIEWER_AGENTS, type ReviewSettings } from "../../common/reviewSettings.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import type { SavedFile } from "../infra/fs/saved-map.js";
import { loopKey, type AwaitedRound, type ReviewLoop, type Untold, type ReviewRound } from "./reviewLoop.js";

export interface KeptLoops {
  loops: Map<string, ReviewLoop>;
  /** After a loop was changed. One that is taken out is noted by itself. */
  save: () => void;
  /** What was sent to a session, when it is a reviewer. */
  noteSent: (session: string, text: string) => void;
  /** Takes up what the last server left, and answers it. */
  restore: () => Promise<ReviewLoop[]>;
  idle: () => Promise<void>;
}

class LoopMap extends Map<string, ReviewLoop> {
  constructor(private readonly onDelete: () => void) {
    super();
  }
  override delete(key: string): boolean {
    const wasThere = super.delete(key);
    if (wasThere) this.onDelete();
    return wasThere;
  }
}

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isSession = (value: unknown): value is string => typeof value === "string" && SESSION_ID_RE.test(value);
const isCount = (value: unknown, most = Number.MAX_SAFE_INTEGER): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= most;
const isOptional = (value: unknown, isValid: (given: unknown) => boolean): boolean => value === undefined || isValid(value);
const isAgent = (value: unknown): boolean => REVIEWER_AGENTS.some((agent) => agent === value);

const isRound = (value: unknown): value is ReviewRound =>
  isRecord(value) && isText(value.head) && (value.verdict === null || value.verdict === "lgtm" || value.verdict === "changes");

const isSettings = (value: unknown): value is ReviewSettings =>
  isRecord(value) &&
  isAgent(value.reviewer) &&
  isCount(value.maxRounds, MAX_REVIEW_ROUNDS) &&
  isCount(value.requiredLgtm, MAX_REQUIRED_LGTM) &&
  isText(value.skill) &&
  isReviewSkillName(value.skill);

const isAwaited = (value: unknown): value is AwaitedRound =>
  isRecord(value) && isText(value.head) && isSession(value.askedOf) && isText(value.sent) && isSettings(value.settings);

const isPrNow = (value: unknown): boolean =>
  isRecord(value) && typeof value.open === "boolean" && isText(value.head) && ["passing", "pending", "failing", "none"].some((ci) => ci === value.ci);

const isRoundEnd = (value: unknown): boolean =>
  isRecord(value) && isSettings(value.settings) && (value.now === null || isPrNow(value.now)) && typeof value.timedOut === "boolean";

const isUntold = (value: unknown): value is Untold => isRecord(value) && isText(value.text) && isOptional(value.end, isRoundEnd);

const isTarget = (value: Record<string, unknown>): boolean =>
  isText(value.repo) && isCount(value.pr) && isSession(value.author) && (value.reviewer === "" || isSession(value.reviewer));

const isLoop = (value: unknown): value is ReviewLoop =>
  isRecord(value) &&
  isTarget(value) &&
  (value.workspace === null || isText(value.workspace)) &&
  Array.isArray(value.rounds) &&
  value.rounds.every(isRound) &&
  isCount(value.launches) &&
  isOptional(value.clone, isText) &&
  isOptional(value.agent, isAgent) &&
  isOptional(value.dir, isText) &&
  isOptional(value.lastSent, isText) &&
  isOptional(value.awaited, isAwaited) &&
  isOptional(value.seedDue, (given) => given === true) &&
  isOptional(value.untold, isUntold);

/** A round is under way after a restart only when it was with the reviewer: the call that was making one is gone. */
const restored = (loop: ReviewLoop): ReviewLoop => ({ ...loop, running: loop.awaited !== undefined });

const loopsIn = (saved: unknown): ReviewLoop[] => (Array.isArray(saved) ? saved : []).filter(isLoop).map(restored);

/** The reviewers a server started that are in what it saved: they are to run on until it is known who still waits for them. */
export const reviewersIn = (saved: unknown): string[] =>
  loopsIn(saved).flatMap(({ reviewer, workspace }) => (workspace === null || reviewer === "" ? [] : [reviewer]));

export function keepReviewLoops(file: SavedFile<ReviewLoop>): KeptLoops {
  let last: Promise<void> = Promise.resolve();
  // What could not be read is still there, and is left alone for as long as this server runs.
  let isUnread = false;
  const loops: Map<string, ReviewLoop> = new LoopMap(() => save());
  const write = async (records: readonly ReviewLoop[]): Promise<void> => {
    try {
      await file.write(records);
    } catch (err) {
      console.warn(`[requestReview] the reviews under way could not be saved: ${messageOf(err)}`);
    }
  };
  // As they are now: a loop is changed in place. One whose first round has not gone out is no more than a claim of the call that makes it.
  const save = (): void => {
    if (isUnread) return;
    const now = structuredClone([...loops.values()].filter(({ launches }) => launches > 0));
    last = last.then(() => write(now));
  };
  return {
    loops,
    save,
    noteSent(session, text) {
      const of = [...loops.values()].filter(({ reviewer }) => reviewer === session);
      of.forEach((loop) => Object.assign(loop, { lastSent: text }));
      if (of.length > 0) save();
    },
    idle: () => last,
    async restore() {
      try {
        const left = loopsIn(await file.read());
        left.forEach((loop) => loops.set(loopKey(loop), loop));
        return left;
      } catch (err) {
        isUnread = true;
        console.error(`[requestReview] the reviews of before could not be read, so they do not go on, and new ones are not saved: ${messageOf(err)}`);
        return [];
      }
    },
  };
}
