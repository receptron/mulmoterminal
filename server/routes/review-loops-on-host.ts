// What the review loops need of this server to go on after a restart (#4308).
import { rename } from "node:fs/promises";
import { homedir } from "node:os";
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, readWhole, savedJsonFile } from "../infra/fs/saved-map.js";
import { heldSessions, isGoneOnHost, isOpenedAnew, noteAgentKept } from "../session/agents-at-work.js";
import { turnReaderOf } from "../session/live-last-turn.js";
import { keepForWork } from "../session/kept-for-work.js";
import { tmuxAgentPaneAlone } from "../infra/process/tmux.js";
import { tmuxSessionsMadeAt } from "../infra/process/tmux-sessions-made.js";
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
import { messageOf } from "../errors.js";
import { DELIVERY_RETRY_MS } from "./deliverWhenFree.js";
import type { ReviewLoop } from "./reviewLoop.js";
import type { CloseIf, ReviewLoopRouteDeps } from "./review-loop-routes.js";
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

/** Those that no page was given since it could not be told whether they run: a page hears of them once it can. */
function createDoubted(): { add: (session: string) => void } {
  const sessions = new Set<string>();
  const lookLater = (): void => {
    setTimeout(() => {
      lookNow().catch((err: unknown) => console.warn(`[requestReview] could not ask which reviewers run: ${messageOf(err)}`));
    }, DELIVERY_RETRY_MS).unref();
  };
  const lookNow = async (): Promise<void> => {
    if (!(await heldSessions.look())) return lookLater();
    const shown = unplacedSessionRows().filter(({ id }) => sessions.has(id));
    sessions.clear();
    shown.forEach(({ id }) => announceUnplaced(id));
  };
  return {
    add: (session) => {
      if (sessions.size === 0) lookLater();
      sessions.add(session);
    },
  };
}

/** Which reviewers a page may give a cell: none that `isSaved` names before `start`, and none of those adopted since that may have ended. */
function offersOf(isSaved: (session: string) => boolean): { start: () => void; adopt: (session: string) => void } {
  // A page would start one that has ended again, in the folder its replacement needs.
  let areOffered = false;
  const adopted = new Set<string>();
  const doubted = createDoubted();
  // One of those taken up may end later, with no terminal here that would tell.
  const mayHaveEnded = (session: string): boolean => {
    if (!adopted.has(session) || ptys.has(session)) return false;
    if (!heldSessions.has(session)) return true;
    if (heldSessions.isCurrent()) return false;
    doubted.add(session);
    return true;
  };
  withholdUnplaced((session) => (areOffered ? mayHaveEnded(session) : isSaved(session)));
  return {
    adopt: (session) => adopted.add(session),
    start: () => {
      const before = unplacedSessionRows().map(({ id }) => id);
      areOffered = true;
      unplacedSessionRows()
        .filter(({ id }) => !before.includes(id))
        .forEach(({ id }) => announceUnplaced(id));
    },
  };
}

type KeptDeps = Pick<KeptLoops, "noteSent"> & { offerReviewers: () => void } & Pick<
    ReviewLoopRouteDeps,
    | "loops"
    | "saveLoops"
    | "restoreLoops"
    | "isSettled"
    | "lookAgain"
    | "isTold"
    | "closeIfOurs"
    | "closeIfAlone"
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
  const offers = offersOf(isSaved);
  const fromBefore = new Set<string>();
  let madeAt: ReadonlyMap<string, number> = new Map();
  // A close ends all that is in the session. Without tmux that is the agent only.
  const isAlone = (session: string): boolean => ptys.get(session)?.tmux === false || tmuxAgentPaneAlone(session, true);
  const closeIfAlone: CloseIf = async (session, close) => {
    // Nothing is waited for between what allows a close and the close: that can change at any moment.
    if (!(fromBefore.has(session) && isOpenedAnew(session)) && isAlone(session)) return close();
    return (await isGoneOnHost(session)) && !ptys.has(session) ? close() : null;
  };
  return {
    offerReviewers: offers.start,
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
      const [isKnown, made] = await Promise.all([heldSessions.look(), tmuxSessionsMadeAt()]);
      isTakenUp = isKnown && made !== null;
      madeAt = made ?? madeAt;
      return isTakenUp;
    },
    lookAgain: () => heldSessions.look(),
    isTold: heldSessions.isCurrent,
    closeIfAlone,
    closeIfOurs: async (session, close) => (fromBefore.has(session) ? closeIfAlone(session, close) : close()),
    runsOn: (session, since = Infinity) => heldSessions.hasPane(session) && !isOpenedAnew(session) && (madeAt.get(session) ?? 0) <= since,
    isOpenedAnew,
    retireReviewer: markSessionPlaced,
    dirOf: (session) => ptys.get(session)?.cwd ?? sessionCwd(session),
    adoptReviewer: ({ reviewer, agent, dir, workspace }) => {
      fromBefore.add(reviewer);
      if (workspace !== null) offers.adopt(reviewer);
      // Not knowing where it works does not make it one that has ended.
      if (agent !== undefined) noteAgentKept(reviewer, { agent, cwd: dir ?? homedir() });
    },
    savedTurnReader: turnReaderOf,
  };
}
