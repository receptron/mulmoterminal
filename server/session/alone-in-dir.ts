// An agent that must be the only one in its directory (#4308). Every agent's terminal is registered where this is asked, with
// nothing awaited between the two, so none can come in between.
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { isWithin } from "../infra/fs/path-within.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { agentsHere, heldSessions, isAtWorkOnHost } from "./agents-at-work.js";
import { loneAgentsIn, noteLoneAgent, unreadReason } from "./lone-agents.js";

export const isIn = (dir: string, cwd: string): boolean => isWithin(canonicalPath(dir), canonicalPath(cwd));

/** A session at work in `dir` that has, or had, a terminal here. */
export const agentHereIn = (dir: string, except?: string): string | undefined =>
  agentsHere().find(([session, { agent, cwd }]) => session !== except && isTerminalAgent(agent) && isIn(dir, cwd))?.[0];

/** Certain that somebody is there, unlike the other reasons not to start. */
export class WorksAlreadyError extends Error {}
export const worksAlready = (session: string, dir: string): Error => new WorksAlreadyError(`session ${session} already works in ${dir}`);

const startingAlone = new Map<string, string>();

export const notSaid = (sessions: readonly string[], dir: string): string =>
  `tmux did not say whether ${sessions.join(", ")} still works in ${dir}. Try again in a moment.`;

/** Why `session` may not be started in `dir`: an agent that was started alone there works there. */
export function notBesideReason(session: string, dir: string): string | null {
  const others = loneAgentsIn(dir, session);
  const other = others.find(isAtWorkOnHost);
  if (other !== undefined) return worksAlready(other, dir).message;
  // Those of the server before this one, until tmux has answered for the first time.
  return others.length > 0 && !heldSessions.isKnown() ? notSaid(others, dir) : unreadReason(dir);
}

/** The start of `session`, which fails when an agent is in `dir` by the time its own would be started. */
export async function startAlone<T>(session: string, dir: string, start: () => Promise<T>): Promise<T> {
  startingAlone.set(session, dir);
  try {
    // Before it starts, so that no agent runs that a server after this one does not know of.
    await noteLoneAgent(session, dir);
    return await start();
  } finally {
    startingAlone.delete(session);
  }
}

/** Throws when `session` was to start alone and would not be. */
export function requireStillAlone(session: string): void {
  const dir = startingAlone.get(session);
  const other = dir === undefined ? undefined : agentHereIn(dir);
  if (dir !== undefined && other !== undefined) throw worksAlready(other, dir);
}
