// An agent that must be the only one in its directory (#4308). Every agent's terminal is registered where this is asked, with
// nothing awaited between the two, so none can come in between.
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { isWithin } from "../infra/fs/path-within.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { agentsHere } from "./agents-at-work.js";

export const isIn = (dir: string, cwd: string): boolean => isWithin(canonicalPath(dir), canonicalPath(cwd));

/** A session at work in `dir` that has, or had, a terminal here. */
export const agentHereIn = (dir: string): string | undefined => agentsHere().find(([, { agent, cwd }]) => isTerminalAgent(agent) && isIn(dir, cwd))?.[0];

export const worksAlready = (session: string, dir: string): Error => new Error(`session ${session} already works in ${dir}`);

const startingAlone = new Map<string, string>();

/** The start of `session`, which fails when an agent is in `dir` by the time its own would be started. */
export async function startAlone<T>(session: string, dir: string, start: () => Promise<T>): Promise<T> {
  startingAlone.set(session, dir);
  try {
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
