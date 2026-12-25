// The conversation of a codex whose terminal here was lost while tmux goes on with it (#4329). Only the rollout that the agent
// itself holds open is taken: by the time one appeared, it could be another session's, and what is recorded stays.
import { readSessionMeta } from "../../../agents/codex/codex-session.js";
import { isLostTerminal } from "../../pty/lost-terminals.js";
import { claimedCodexRollouts, codexRollouts, rememberCodexRollout } from "../../registry.js";
import type { PtyEntry } from "../../types.js";
import { findRolloutOfAgentPane } from "./codex-open-rollout-recovery.js";

// codex opens it with its first turn, which can be hours away.
const LOOK_EVERY_MS = 10_000;
const untilNextLook = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS).unref());

// Paths are claimed only by this process; the log also knows conversations other cells resumed.
export const mappedElsewhere = (sessionId: string, conversationId: string): boolean =>
  [...codexRollouts.values()].some((record) => record.conversationId === conversationId && record.sessionId !== sessionId);

/** Until it is found, the agent has ended, or the session has a terminal again, whose start looks for itself. */
export async function recordRolloutOfLost(sessionId: string, terminal: PtyEntry, search: { root: string; cwd: string }): Promise<void> {
  while (isLostTerminal(sessionId, terminal)) {
    const file = await findRolloutOfAgentPane(sessionId, search.root, claimedCodexRollouts);
    if (file === undefined) return;
    const meta = file === null ? null : await readSessionMeta(file);
    if (!isLostTerminal(sessionId, terminal)) return;
    if (file !== null && meta !== null && !claimedCodexRollouts.has(file) && !mappedElsewhere(sessionId, meta.id)) {
      claimedCodexRollouts.add(file);
      rememberCodexRollout(sessionId, meta.id, search.cwd);
      return;
    }
    await untilNextLook();
  }
}
