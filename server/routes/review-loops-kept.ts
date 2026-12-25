// The review loops of this server, kept over its restart (#4308): both agents go on in tmux meanwhile, and the author
// waits for a line that only the server can type.
import { isRecord } from "../../common/isRecord.js";
import { MAX_REQUIRED_LGTM, MAX_REVIEW_ROUNDS, isReviewSkillName, REVIEWER_AGENTS, type ReviewSettings } from "../../common/reviewSettings.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import type { SavedFile } from "../infra/fs/saved-map.js";
import { loopKey, type AwaitedRound, type ReviewLoop, type ReviewRound } from "./reviewLoop.js";

export interface KeptLoops {
  loops: Map<string, ReviewLoop>;
  /** After a loop was changed. One that is taken out is noted by itself. */
  save: () => void;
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

const isAwaited = (value: unknown): value is AwaitedRound => isRecord(value) && isText(value.head) && isText(value.sent) && isSettings(value.settings);

const isTarget = (value: Record<string, unknown>): boolean => isText(value.repo) && isCount(value.pr) && isSession(value.author) && isSession(value.reviewer);

const isLoop = (value: unknown): value is ReviewLoop =>
  isRecord(value) &&
  isTarget(value) &&
  (value.workspace === null || isText(value.workspace)) &&
  Array.isArray(value.rounds) &&
  value.rounds.every(isRound) &&
  isCount(value.launches) &&
  isOptional(value.clone, isText) &&
  isOptional(value.agent, isAgent) &&
  isOptional(value.awaited, isAwaited) &&
  isOptional(value.untold, isText);

/** A round is under way after a restart only when it was with the reviewer: the call that was making one is gone. */
const restored = (loop: ReviewLoop): ReviewLoop => ({ ...loop, running: loop.awaited !== undefined });

export function keepReviewLoops(file: SavedFile<ReviewLoop>): KeptLoops {
  let last: Promise<void> = Promise.resolve();
  const loops: Map<string, ReviewLoop> = new LoopMap(() => save());
  const write = async (records: readonly ReviewLoop[]): Promise<void> => {
    try {
      await file.write(records);
    } catch (err) {
      console.warn(`[requestReview] the reviews under way could not be saved: ${messageOf(err)}`);
    }
  };
  // As they are now: a loop is changed in place. One whose reviewer is still to be started has nobody to go on with.
  const save = (): void => {
    const now = structuredClone([...loops.values()].filter(({ reviewer }) => reviewer !== ""));
    last = last.then(() => write(now));
  };
  return {
    loops,
    save,
    idle: () => last,
    async restore() {
      try {
        const saved = await file.read();
        const left = (Array.isArray(saved) ? saved : []).filter(isLoop).map(restored);
        left.forEach((loop) => loops.set(loopKey(loop), loop));
        return left;
      } catch (err) {
        console.error(`[requestReview] the reviews of before could not be read: ${messageOf(err)}`);
        return [];
      }
    },
  };
}
