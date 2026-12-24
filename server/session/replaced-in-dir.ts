// An agent the server started alone in a worktree takes the place of whichever ended there before: no grid starts that one
// again beside it, neither for a cell it is still to get nor for one it has (#4308).
import { isManagedWorktree, repoRoot } from "../git/worktrees.js";
import { tmuxAgentDirs, tmuxHasSessionAsync } from "../infra/process/tmux.js";
import { agentsHere } from "./agents-at-work.js";
import { isIn, worksAlready } from "./alone-in-dir.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { markSessionPlaced, placedSessionsHydrated, ptys, sessionCwd, unplacedSessionRows, unplacedSessionsHydrated } from "./registry.js";
import { openedByUser } from "./user-sessions.js";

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

/** Why the conversation of `session`, which has ended, is not to go on in `cwd`: an agent that the user did not open works in
 *  that worktree now. Null when it may, and when tmux does not say who works there. */
export async function replacedReason(session: string, cwd: string): Promise<string | null> {
  const repo = await repoRoot(cwd).catch(() => null);
  if (!repo || !isManagedWorktree(repo, cwd)) return null;
  // It is only connected to then, also when no more than a shell beside its agent is left.
  if (ptys.has(session) || (await tmuxHasSessionAsync(session))) return null;
  const inTmux = await tmuxAgentDirs();
  if (inTmux === null) return null;
  const isHere = (where: string): boolean => isIn(cwd, where);
  const here = agentsHere().flatMap(([id, entry]) => (isTerminalAgent(entry.agent) && isHere(entry.cwd) ? [id] : []));
  // psmux names no directory.
  const left = [...inTmux].filter(([id, dirs]) => (dirs.length > 0 ? dirs : [sessionCwd(id) ?? []].flat()).some(isHere)).map(([id]) => id);
  const others = [...new Set([...here, ...left])].filter((id) => id !== session);
  const areUsers = await Promise.all(others.map(openedByUser));
  const other = others.find((_id, at) => !areUsers[at]);
  return other === undefined ? null : worksAlready(other, cwd).message;
}
