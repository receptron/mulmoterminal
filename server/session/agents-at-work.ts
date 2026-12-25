// Which sessions' agents run, with or without a terminal here (#4308). A session goes on in tmux over a restart of the
// server, and when its client is lost.
import { tmuxAgentsHeld, tmuxHeldIfInstalled, tmuxIsPsmux } from "../infra/process/tmux.js";
import type { SessionAgent } from "../../common/sessionAgent.js";
import { endingAgents, hasEnded, isEnding } from "./pty/ending-ptys.js";
import { ptys } from "./registry.js";
import type { PtyEntry } from "./types.js";

// What a new session takes to show its agent in tmux, on a machine under load.
const START_GRACE_MS = 10_000;

// Another look that overtakes this one is rare, and each new one starts as the newest.
const SIGHT_ATTEMPTS = 3;

type Client = Pick<PtyEntry, "recordsExit" | "reattached">;

export interface HeldSessions {
  has: (session: string) => boolean;
  /** The last look found the agent's own pane. `has` also counts a session that has only lost its terminal here since. */
  hasPane: (session: string) => boolean;
  /** False until tmux has answered once: nothing it holds is known by then. */
  isKnown: () => boolean;
  /** Its terminal here is gone, and tmux was just seen to hold it. */
  note: (session: string) => void;
  /** Asks tmux again; false when what is known may be of before, for tmux did not answer. */
  look: () => Promise<boolean>;
  /** The agent's own pane is there by an answer asked for by this call, with none since that was asked for later. What another look found
   *  may be of before the agent ended. */
  isSeen: (session: string) => Promise<boolean>;
  /** Tmux answered the newest look that is over. */
  isCurrent: () => boolean;
  /** The session's agent was started under the recorder, whichever server started it. */
  noteRecorded: (session: string) => void;
  /** Its agent has ended, though its terminal here goes on: the user has a shell beside it. */
  isAgentOver: (session: string, client: Client) => boolean;
}

export interface HeldSessionsDeps {
  /** The sessions whose agent's pane tmux holds; null when it did not answer. */
  list: () => Promise<readonly string[] | null>;
  /** What `list` names is an agent's own pane, and not only its session, which a shell beside it keeps as well. */
  tellsAgents: () => boolean;
  /** The terminals here, by session. */
  clients: () => Iterable<readonly [string, Client]>;
  now: () => number;
}

/** Which terminals here outlived their agent. By the terminal, so that a new one of the same session starts afresh. */
function overAgents({ clients, now }: HeldSessionsDeps): Pick<HeldSessions, "noteRecorded" | "isAgentOver"> & { note: (held: ReadonlySet<string>) => void } {
  const recorded = new Set<string>();
  // Attached to with no agent's pane there: over, when it is known to have had one that the recorder started.
  const attachedToNone = new WeakSet<Client>();
  const seen = new WeakSet<Client>();
  const missingSince = new WeakMap<Client, number>();
  const over = new WeakSet<Client>();
  const noteMissing = (client: Client): void => {
    // Only an agent started under the recorder is known by its pane, and one attached to may be of a version before it.
    if (!client.recordsExit) return;
    if (client.reattached && !seen.has(client)) {
      attachedToNone.add(client);
      return;
    }
    const since = missingSince.get(client) ?? now();
    missingSince.set(client, since);
    if (now() - since >= START_GRACE_MS) over.add(client);
  };
  return {
    noteRecorded: (session) => recorded.add(session),
    isAgentOver: (session, client) => over.has(client) || (attachedToNone.has(client) && recorded.has(session)),
    note: (held) => {
      held.forEach((session) => recorded.add(session));
      [...clients()].forEach(([session, client]) => {
        if (!held.has(session)) return noteMissing(client);
        seen.add(client);
        attachedToNone.delete(client);
        missingSince.delete(client);
        over.delete(client);
      });
    },
  };
}

export function createHeldSessions(deps: HeldSessionsDeps): HeldSessions {
  const over = overAgents(deps);
  let held: ReadonlySet<string> = new Set();
  let asked = 0;
  let answered = 0;
  let isCurrent = false;
  let newestOver = 0;
  // By the look that was the newest as it was noted: an answer that was asked for before says nothing of it.
  const noted = new Map<string, number>();
  /** What became of this one look: null when tmux did not answer it, and false when one that was asked for later is over already. */
  const lookOnce = async (): Promise<boolean | null> => {
    asked += 1;
    const mine = asked;
    const now = await deps.list();
    const isNewest = mine > newestOver;
    if (isNewest) [newestOver, isCurrent] = [mine, now !== null];
    if (now === null) return null;
    if (mine > answered) {
      answered = mine;
      held = new Set(now);
      over.note(held);
      noted.forEach((at, session) => at < mine && noted.delete(session));
    }
    return isNewest;
  };
  const isSeen = async (session: string, attempts = SIGHT_ATTEMPTS): Promise<boolean> => {
    const isNewest = await lookOnce();
    if (isNewest === false && attempts > 1) return isSeen(session, attempts - 1);
    return isNewest === true && deps.tellsAgents() && held.has(session);
  };
  return {
    isSeen: (session) => isSeen(session),
    has: (session) => held.has(session) || noted.has(session),
    hasPane: (session) => held.has(session),
    isKnown: () => answered > 0,
    isCurrent: () => isCurrent,
    note: (session) => noted.set(session, asked),
    noteRecorded: over.noteRecorded,
    isAgentOver: over.isAgentOver,
    async look() {
      await lookOnce();
      return isCurrent;
    },
  };
}

export const heldSessions = createHeldSessions({ list: () => tmuxAgentsHeld(), tellsAgents: () => !tmuxIsPsmux(), clients: () => ptys, now: () => Date.now() });

export function isAtWorkOnHost(session: string): boolean {
  const client = ptys.get(session);
  // One that was told to end works on until it has.
  return heldSessions.has(session) || isEnding(session) || (client !== undefined && !heldSessions.isAgentOver(session, client));
}

/** It runs in tmux with no terminal here to type into. */
export const runsUnopenedOnHost = (session: string): boolean => !ptys.has(session) && heldSessions.has(session);

type AgentHere = Pick<PtyEntry, "cwd" | "reattached"> & { agent: SessionAgent };
const agentsWithoutClient = new Map<string, AgentHere>();

/** Its terminal here is gone, and tmux still holds it. The terminal has to be given once it is forgotten. */
export function noteClientLost(session: string, client: AgentHere | undefined = ptys.get(session)): void {
  if (client !== undefined) {
    // A later terminal only reattaches to what an earlier one has opened anew.
    const reattached = client.reattached === true && !isOpenedAnew(session);
    agentsWithoutClient.set(session, { agent: client.agent, cwd: client.cwd, ...(reattached && { reattached }) });
  }
  heldSessions.note(session);
}

/** For one that runs on from before a restart of the server, which has had no terminal here. */
export function noteAgentKept(session: string, agent: AgentHere): void {
  if (runsUnopenedOnHost(session)) agentsWithoutClient.set(session, { ...agent, reattached: true });
}

/** This server has opened the session again after it had ended, also when it has lost its terminal since. */
export const isOpenedAnew = (session: string): boolean =>
  [ptys.get(session), agentsWithoutClient.get(session)].some((client) => client !== undefined && client.reattached !== true);

/** Where it works, while it runs with no terminal here. */
export const dirOfUnopened = (session: string): string | undefined => (runsUnopenedOnHost(session) ? agentsWithoutClient.get(session)?.cwd : undefined);

/** The agent at work in the session, also while it has lost its terminal here. */
export const agentAtWorkOnHost = (session: string): SessionAgent | undefined =>
  isAtWorkOnHost(session) ? (ptys.get(session) ?? agentsWithoutClient.get(session))?.agent : undefined;

/** What had a terminal here, and is at work now, also while it has lost that or takes its time to end. */
export const agentsHere = (): [string, AgentHere][] => [...[...agentsWithoutClient, ...ptys].filter(([session]) => isAtWorkOnHost(session)), ...endingAgents()];

/** Whether it is certain that nothing of the session is left, a shell beside the agent included. */
export async function isGoneOnHost(session: string): Promise<boolean> {
  if (!(await hasEnded(session))) return false;
  const left = await tmuxHeldIfInstalled();
  return left !== null && !left.includes(session) && !ptys.has(session);
}
