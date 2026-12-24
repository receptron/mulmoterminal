// An agent that must be the only one in its directory (#4308). Every agent's terminal is registered where this is asked, with
// nothing awaited between the two, so none can come in between.
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { isWithin } from "../infra/fs/path-within.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { agentsHere, isAtWorkOnHost } from "./agents-at-work.js";

export const isIn = (dir: string, cwd: string): boolean => isWithin(canonicalPath(dir), canonicalPath(cwd));

/** A session at work in `dir` that has, or had, a terminal here. */
export const agentHereIn = (dir: string): string | undefined => agentsHere().find(([, { agent, cwd }]) => isTerminalAgent(agent) && isIn(dir, cwd))?.[0];

export const worksAlready = (session: string, dir: string): Error => new Error(`session ${session} already works in ${dir}`);

const startingAlone = new Map<string, string>();
const startedAlone = new Map<string, string>();

/** The server started it alone in `dir`, this one or the one before it. */
export function noteStartedAlone(session: string, dir: string): void {
  startedAlone.set(session, dir);
}

/** A new agent has started in the session: unless the server started it alone, it is the user's own, whoever started the first. */
export function noteStarted(session: string): void {
  const dir = startingAlone.get(session);
  if (dir === undefined) startedAlone.delete(session);
  else noteStartedAlone(session, dir);
}

/** The others that were started alone in the very directory, at work or not. */
export function startedAloneIn(dir: string, session: string): string[] {
  const others = [...startedAlone].filter(([other]) => other !== session);
  if (others.length === 0) return [];
  const here = canonicalPath(dir);
  return others.filter(([, where]) => canonicalPath(where) === here).map(([other]) => other);
}

/** Why `session` may not be started in `dir`: an agent that was started alone there works there. */
export function notBesideReason(session: string, dir: string): string | null {
  const other = startedAloneIn(dir, session).find(isAtWorkOnHost);
  return other === undefined ? null : worksAlready(other, dir).message;
}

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
