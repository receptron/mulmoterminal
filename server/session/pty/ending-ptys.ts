// Agents with no terminal multiplexer that were told to end and have not yet (#4308): an agent may take its time, and until then
// it works on in its directory though its terminal is registered no more.
import type { PtyEntry } from "../types.js";
import { PTY_KILL_GRACE_MS, ptyHasExited } from "./pty-kill.js";

type Ending = Pick<PtyEntry, "agent" | "cwd" | "term">;

const LOOK_INTERVAL_MS = 50;
// One that did not listen is killed once the grace is over.
const LONGEST_MS = PTY_KILL_GRACE_MS + 1000;

// By the terminal: a session that is started again may be ended again before the first of the two is over.
const ending = new Map<Ending["term"], [string, Ending]>();

const forgetEnded = (): void => [...ending.keys()].filter(ptyHasExited).forEach((term) => ending.delete(term));

export function endingAgents(): [string, Ending][] {
  forgetEnded();
  return [...ending.values()];
}

export function noteEnding(session: string, { agent, cwd, term }: Ending): void {
  ending.set(term, [session, { agent, cwd, term }]);
  forgetEnded();
}

/** It was told to end, and still runs. */
export const isEnding = (session: string): boolean => endingAgents().some(([one]) => one === session);

/** False when it goes on for longer than an end may take. */
export async function hasEnded(session: string): Promise<boolean> {
  const until = Date.now() + LONGEST_MS;
  while (isEnding(session)) {
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, LOOK_INTERVAL_MS));
  }
  return true;
}
