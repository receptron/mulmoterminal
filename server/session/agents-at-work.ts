// Which sessions' agents run, with or without a terminal here (#4308). A session goes on in tmux over a restart of the
// server, and when its client is lost.
import { tmuxAgentsHeld, tmuxHeldIfInstalled } from "../infra/process/tmux.js";
import { ptys } from "./registry.js";

export interface HeldSessions {
  has: (session: string) => boolean;
  /** Its terminal here is gone, and tmux was just seen to hold it. */
  note: (session: string) => void;
  /** Asks tmux again; false when it did not answer, and what was known stays. */
  look: () => Promise<boolean>;
}

export function createHeldSessions(list: () => Promise<readonly string[] | null>): HeldSessions {
  let held: ReadonlySet<string> = new Set();
  let asked = 0;
  let answered = 0;
  // By the look that was the newest as it was noted: an answer that was asked for before says nothing of it.
  const noted = new Map<string, number>();
  return {
    has: (session) => held.has(session) || noted.has(session),
    note: (session) => noted.set(session, asked),
    async look() {
      asked += 1;
      const mine = asked;
      const now = await list();
      if (now === null) return false;
      // A later look has answered already.
      if (mine < answered) return true;
      answered = mine;
      held = new Set(now);
      noted.forEach((at, session) => at < mine && noted.delete(session));
      return true;
    },
  };
}

export const heldSessions = createHeldSessions(() => tmuxAgentsHeld());

export const isAtWorkOnHost = (session: string): boolean => ptys.has(session) || heldSessions.has(session);

/** Whether it is certain that nothing of the session is left, a shell beside the agent included. */
export async function isGoneOnHost(session: string): Promise<boolean> {
  const left = await tmuxHeldIfInstalled();
  return left !== null && !left.includes(session) && !ptys.has(session);
}
