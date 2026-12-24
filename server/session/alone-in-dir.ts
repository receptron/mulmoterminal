// An agent that must be the only one in its directory (#4308). Every agent's terminal is registered where this is asked, with
// nothing awaited between the two, so none can come in between.
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { isWithin } from "../infra/fs/path-within.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { isAtWorkOnHost } from "./agents-at-work.js";
import { ptys } from "./registry.js";

export const isIn = (dir: string, cwd: string): boolean => isWithin(canonicalPath(dir), canonicalPath(cwd));

/** A session at work in `dir` with a terminal here. */
export const terminalAgentIn = (dir: string): string | undefined =>
  [...ptys].find(([session, { agent, cwd }]) => isTerminalAgent(agent) && isAtWorkOnHost(session) && isIn(dir, cwd))?.[0];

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
  const other = dir === undefined ? undefined : terminalAgentIn(dir);
  if (dir !== undefined && other !== undefined) throw worksAlready(other, dir);
}
