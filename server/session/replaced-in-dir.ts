// An agent the server started alone in a worktree takes the place of whichever ended there before: no grid starts that one
// again beside it, neither for a cell it is still to get nor for one it has (#4308).
import { tmuxHasSessionAsync } from "../infra/process/tmux.js";
import { heldSessions } from "./agents-at-work.js";
import { isIn, notBesideReason, notSaid } from "./alone-in-dir.js";
import { loneAgentsIn, unreadReason } from "./lone-agents.js";
import { markSessionPlaced, placedSessionsHydrated, ptys, sessionCwd, unplacedSessionRows, unplacedSessionsHydrated } from "./registry.js";

/** Those that still wait for a cell in `dir` get none any more, now that `session` has started alone there. */
export async function giveNoCellBeside(session: string, dir: string): Promise<void> {
  await Promise.all([unplacedSessionsHydrated, placedSessionsHydrated]);
  const endedThere = ({ id, agent }: { id: string; agent: string }): boolean => {
    const cwd = sessionCwd(id);
    return id !== session && agent !== "shell" && cwd !== null && isIn(dir, cwd);
  };
  unplacedSessionRows()
    .filter(endedThere)
    .forEach(({ id }) => markSessionPlaced(id));
}

/** Why a cell may not start the agent of `session` in `cwd`: one that the server started alone works there, or may. It is
 *  asked again, without waiting, right before the start (startAgentPty). */
export async function replacedReason(session: string, cwd: string): Promise<string | null> {
  const others = loneAgentsIn(cwd, session);
  if (others.length === 0 && unreadReason(cwd) === null) return null;
  // It is only connected to then, also when no more than a shell beside its agent is left.
  if (ptys.has(session) || (await tmuxHasSessionAsync(session))) return null;
  const isKnown = await heldSessions.look();
  return notBesideReason(session, cwd) ?? (isKnown || others.length === 0 ? null : notSaid(others, cwd));
}
