// What the review loops need of this server to go on after a restart (#4308).
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, savedJsonFile } from "../infra/fs/saved-map.js";
import { heldSessions, noteAgentKept } from "../session/agents-at-work.js";
import { turnReaderOf } from "../session/live-last-turn.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { devTerminalCwdsHydrated, sessionCwd } from "../session/registry.js";
import type { ReviewLoopRouteDeps } from "./review-loop-routes.js";
import { keepReviewLoops } from "./review-loops-kept.js";

type KeptDeps = Pick<ReviewLoopRouteDeps, "loops" | "saveLoops" | "restoreLoops" | "isSettled" | "adoptReviewer" | "savedTurnReader">;

export function reviewLoopsOnHost(): KeptDeps {
  const kept = keepReviewLoops(savedJsonFile(perServerFile(MULMOTERMINAL_HOME, "review-loops", BIND_HOST, PORT), "[requestReview] the saved reviews"));
  trackPersistQueue(kept.idle);
  return {
    loops: kept.loops,
    saveLoops: kept.save,
    restoreLoops: kept.restore,
    isSettled: async () => {
      await devTerminalCwdsHydrated;
      return heldSessions.isKnown() || heldSessions.look();
    },
    adoptReviewer: ({ reviewer, agent, workspace }) => {
      const cwd = workspace ?? sessionCwd(reviewer);
      if (agent !== undefined && cwd !== null) noteAgentKept(reviewer, { agent, cwd });
    },
    savedTurnReader: turnReaderOf,
  };
}
