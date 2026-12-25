// What the review loops need of this server to go on after a restart (#4308).
import { rename } from "node:fs/promises";
import { homedir } from "node:os";
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, readWhole, savedJsonFile } from "../infra/fs/saved-map.js";
import { heldSessions, isOpenedAnew, noteAgentKept } from "../session/agents-at-work.js";
import { turnReaderOf } from "../session/live-last-turn.js";
import { keepForWork } from "../session/kept-for-work.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import {
  devTerminalCwdsHydrated,
  markSessionPlaced,
  placedSessionsSaved,
  ptys,
  sessionCwd,
  unplacedSessionRows,
  withholdUnplaced,
} from "../session/registry.js";
import { announceUnplaced } from "../session/unplaced-announce.js";
import type { ReviewLoop } from "./reviewLoop.js";
import type { ReviewLoopRouteDeps } from "./review-loop-routes.js";
import { keepReviewLoops, reviewersIn, type KeptLoops } from "./review-loops-kept.js";

/** Every session, when the file cannot be read. */
function savedReviewers(file: string): (session: string) => boolean {
  let known: ReadonlySet<string> | null = null;
  return (session) => {
    try {
      known ??= new Set(reviewersIn(readWhole(file, () => true)));
      return known.has(session);
    } catch {
      return true;
    }
  };
}

type KeptDeps = Pick<KeptLoops, "noteSent"> & { offerReviewers: () => void } & Pick<
    ReviewLoopRouteDeps,
    | "loops"
    | "saveLoops"
    | "restoreLoops"
    | "isSettled"
    | "lookAgain"
    | "runsOn"
    | "isOpenedAnew"
    | "retireReviewer"
    | "dirOf"
    | "adoptReviewer"
    | "savedTurnReader"
  >;

export function reviewLoopsOnHost(): KeptDeps {
  const file = perServerFile(MULMOTERMINAL_HOME, "review-loops", BIND_HOST, PORT);
  const saved = savedJsonFile<ReviewLoop>(file, "[requestReview] the saved reviews");
  const kept = keepReviewLoops({
    ...saved,
    // Once no review names a reviewer that has ended, only its mark keeps the next server from offering it to a page.
    write: async (records) => {
      await placedSessionsSaved();
      await saved.write(records);
    },
    setAside: async () => {
      const aside = `${file}.unreadable-${Date.now()}`;
      await rename(file, aside);
      return aside;
    },
  });
  trackPersistQueue(kept.idle);
  let isTakenUp = false;
  const isSaved = savedReviewers(file);
  // For the sweep of idle sessions at boot, which comes before anything is taken up.
  keepForWork("saved-reviews", (session) => !isTakenUp && isSaved(session));
  // A page would start one that has ended again, in the folder its replacement needs.
  let areOffered = false;
  const adopted = new Set<string>();
  // One of those taken up may end later, with no terminal here that would tell.
  const hasEnded = (session: string): boolean => adopted.has(session) && !ptys.has(session) && !heldSessions.has(session);
  withholdUnplaced((session) => (areOffered ? hasEnded(session) : isSaved(session)));
  return {
    offerReviewers: () => {
      const before = unplacedSessionRows().map(({ id }) => id);
      areOffered = true;
      unplacedSessionRows()
        .filter(({ id }) => !before.includes(id))
        .forEach(({ id }) => announceUnplaced(id));
    },
    loops: kept.loops,
    saveLoops: kept.save,
    noteSent: kept.noteSent,
    restoreLoops: async () => {
      const left = await kept.restore();
      isTakenUp = left.length === 0;
      return left;
    },
    isSettled: async () => {
      await devTerminalCwdsHydrated;
      // Now, whatever is known already: an agent can have ended since, and left its session to a shell beside it.
      isTakenUp = await heldSessions.look();
      return isTakenUp;
    },
    lookAgain: () => heldSessions.look(),
    runsOn: (session) => heldSessions.hasPane(session) && !isOpenedAnew(session),
    isOpenedAnew,
    retireReviewer: markSessionPlaced,
    dirOf: (session) => ptys.get(session)?.cwd ?? sessionCwd(session),
    adoptReviewer: ({ reviewer, agent, dir, workspace }) => {
      if (workspace !== null) adopted.add(reviewer);
      // Not knowing where it works does not make it one that has ended.
      if (agent !== undefined) noteAgentKept(reviewer, { agent, cwd: dir ?? homedir() });
    },
    savedTurnReader: turnReaderOf,
  };
}
