// Which sessions' agents run, with or without a terminal here (#4308). A session goes on in tmux over a restart of the
// server, and when its client is lost.
import { tmuxAgentsHeld, tmuxHeldIfInstalled } from "../infra/process/tmux.js";
import type { SessionAgent } from "../../common/sessionAgent.js";
import { ptys } from "./registry.js";
import type { PtyEntry } from "./types.js";

// What a new session takes to show its agent in tmux, on a machine under load.
const START_GRACE_MS = 10_000;

type Client = Pick<PtyEntry, "recordsExit" | "reattached">;

export interface HeldSessions {
  has: (session: string) => boolean;
  /** Its terminal here is gone, and tmux was just seen to hold it. */
  note: (session: string) => void;
  /** Asks tmux again; false when it did not answer, and what was known stays. */
  look: () => Promise<boolean>;
  /** Its agent has ended, though its terminal here goes on: the user has a shell beside it. */
  isAgentOver: (client: Client) => boolean;
}

export interface HeldSessionsDeps {
  /** The sessions whose agent's pane tmux holds; null when it did not answer. */
  list: () => Promise<readonly string[] | null>;
  /** The terminals here, by session. */
  clients: () => Iterable<readonly [string, Client]>;
  now: () => number;
}

/** Which terminals here outlived their agent. By the terminal, so that a new one of the same session starts afresh. */
function overAgents({ clients, now }: HeldSessionsDeps): { note: (held: ReadonlySet<string>) => void; has: (client: Client) => boolean } {
  const seen = new WeakSet<Client>();
  const missingSince = new WeakMap<Client, number>();
  const over = new WeakSet<Client>();
  const noteMissing = (client: Client): void => {
    // Only an agent started under the recorder is known by its pane, and one attached to may be of a version before it.
    if (!client.recordsExit || (client.reattached && !seen.has(client))) return;
    const since = missingSince.get(client) ?? now();
    missingSince.set(client, since);
    if (now() - since >= START_GRACE_MS) over.add(client);
  };
  return {
    has: (client) => over.has(client),
    note: (held) =>
      [...clients()].forEach(([session, client]) => {
        if (!held.has(session)) return noteMissing(client);
        seen.add(client);
        missingSince.delete(client);
        over.delete(client);
      }),
  };
}

export function createHeldSessions(deps: HeldSessionsDeps): HeldSessions {
  const over = overAgents(deps);
  let held: ReadonlySet<string> = new Set();
  let asked = 0;
  let answered = 0;
  // By the look that was the newest as it was noted: an answer that was asked for before says nothing of it.
  const noted = new Map<string, number>();
  return {
    has: (session) => held.has(session) || noted.has(session),
    note: (session) => noted.set(session, asked),
    isAgentOver: over.has,
    async look() {
      asked += 1;
      const mine = asked;
      const now = await deps.list();
      if (now === null) return false;
      // A later look has answered already.
      if (mine < answered) return true;
      answered = mine;
      held = new Set(now);
      over.note(held);
      noted.forEach((at, session) => at < mine && noted.delete(session));
      return true;
    },
  };
}

export const heldSessions = createHeldSessions({ list: () => tmuxAgentsHeld(), clients: () => ptys, now: () => Date.now() });

export function isAtWorkOnHost(session: string): boolean {
  const client = ptys.get(session);
  return heldSessions.has(session) || (client !== undefined && !heldSessions.isAgentOver(client));
}

/** It runs in tmux with no terminal here to type into. */
export const runsUnopenedOnHost = (session: string): boolean => !ptys.has(session) && isAtWorkOnHost(session);

const agentsWithoutClient = new Map<string, SessionAgent>();

/** Its terminal here has exited, and tmux still holds it. Asked for before the terminal is forgotten. */
export function noteClientLost(session: string): void {
  const agent = ptys.get(session)?.agent;
  if (agent !== undefined) agentsWithoutClient.set(session, agent);
  heldSessions.note(session);
}

/** The agent at work in the session, also while it has lost its terminal here. */
export const agentAtWorkOnHost = (session: string): SessionAgent | undefined =>
  isAtWorkOnHost(session) ? (ptys.get(session)?.agent ?? agentsWithoutClient.get(session)) : undefined;

/** Whether it is certain that nothing of the session is left, a shell beside the agent included. */
export async function isGoneOnHost(session: string): Promise<boolean> {
  const left = await tmuxHeldIfInstalled();
  return left !== null && !left.includes(session) && !ptys.has(session);
}
