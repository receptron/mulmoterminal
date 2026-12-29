// How many agents of each session, the main one included, sent a prompt or tool hook in the last
// minute (#4387), and telling each session's browser when that changes.
import { isWorkingEvent, type TurnFacts } from "./activity-hook.js";

const ACTIVE_WINDOW_MS = 60_000;
const DEFAULT_INTERVAL_MS = 5000;
// Both far above any real session: the ids come from request bodies.
const MAX_AGENTS = 1000;
const MAX_AGENT_ID_LENGTH = 256;
// No subagent id is empty (subagentIdOf), so this cannot collide with one.
const MAIN_AGENT = "";

export interface AgentHook {
  event: string;
  agentId: string | undefined;
  turn: TurnFacts;
}

export interface ActiveAgentsDeps {
  /** Each session a browser is attached to, keyed to that browser's socket. */
  connectedSessions: () => ReadonlyMap<string, object>;
  publish: (id: string, count: number) => void;
  now?: () => number;
  intervalMs?: number;
}

// When each agent of a session was last heard of.
type LastSeen = Map<string, number>;

const TURN_END_EVENTS: ReadonlySet<string> = new Set(["Stop", "StopFailure"]);
const endsAllWork = ({ event, agentId, turn }: AgentHook): boolean => TURN_END_EVENTS.has(event) && agentId === undefined && !turn.backgroundTasks;

export function createActiveAgents(deps: ActiveAgentsDeps) {
  const now = deps.now ?? Date.now;
  const sessions = new Map<string, LastSeen>();
  const published = new Map<string, { socket: object; count: number }>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const report = (id: string, socket: object): void => {
    const count = sessions.get(id)?.size ?? 0;
    const last = published.get(id);
    if (last?.socket === socket && last.count === count) return;
    published.set(id, { socket, count });
    deps.publish(id, count);
  };

  const heard = (id: string, agent: string): void => {
    if (agent.length > MAX_AGENT_ID_LENGTH) return;
    const seen = sessions.get(id) ?? new Map<string, number>();
    if (!seen.has(agent) && seen.size >= MAX_AGENTS) return;
    seen.set(agent, now());
    sessions.set(id, seen);
  };

  // Told at once: left to the next tick, a turn started right after would show the ended one's agents.
  const clear = (id: string): void => {
    sessions.delete(id);
    const socket = deps.connectedSessions().get(id);
    if (socket) report(id, socket);
  };

  const note = (id: string, hook: AgentHook): void => {
    if (endsAllWork(hook)) clear(id);
    else if (isWorkingEvent(hook.event)) heard(id, hook.agentId ?? MAIN_AGENT);
  };

  const forgetSilent = (id: string, seen: LastSeen, nowMs: number): void => {
    [...seen].filter(([, atMs]) => nowMs - atMs >= ACTIVE_WINDOW_MS).forEach(([agent]) => seen.delete(agent));
    if (seen.size === 0) sessions.delete(id);
  };

  function tick(): void {
    const nowMs = now();
    [...sessions].forEach(([id, seen]) => forgetSilent(id, seen, nowMs));
    const connected = deps.connectedSessions();
    [...published.keys()].filter((id) => !connected.has(id)).forEach((id) => published.delete(id));
    connected.forEach((socket, id) => report(id, socket));
  }

  function start(): void {
    if (timer === null) timer = setInterval(tick, deps.intervalMs ?? DEFAULT_INTERVAL_MS);
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  // Exists so "a quiet session frees its record" is tested rather than asserted.
  const trackedSessionCount = (): number => sessions.size;

  return { note, tick, start, stop, trackedSessionCount };
}
