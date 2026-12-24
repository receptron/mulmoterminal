// Agents with no terminal multiplexer that were told to end and have not yet (#4308): an agent may take its time, and until then
// it works on in its directory though its terminal is registered no more.
import type { PtyEntry } from "../types.js";
import { PTY_KILL_GRACE_MS, ptyHasExited } from "./pty-kill.js";

type Ending = Pick<PtyEntry, "agent" | "cwd" | "term">;

const LOOK_INTERVAL_MS = 50;
// One that did not listen is killed once the grace is over.
const LONGEST_MS = PTY_KILL_GRACE_MS + 1000;

const ending = new Map<string, Ending>();

const isEnding = (session: string): boolean => {
  const entry = ending.get(session);
  if (entry === undefined) return false;
  if (!ptyHasExited(entry.term)) return true;
  ending.delete(session);
  return false;
};

export function noteEnding(session: string, { agent, cwd, term }: Ending): void {
  ending.set(session, { agent, cwd, term });
  // Those that have ended are let go of.
  endingAgents();
}

export const endingAgents = (): [string, Ending][] => [...ending].filter(([session]) => isEnding(session));

/** False when it goes on for longer than an end may take. */
export async function hasEnded(session: string): Promise<boolean> {
  const until = Date.now() + LONGEST_MS;
  while (isEnding(session)) {
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, LOOK_INTERVAL_MS));
  }
  return true;
}
