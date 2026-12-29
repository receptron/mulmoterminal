// How many agents of each session, the main one included, reported something in the last minute
// (#4387), and telling each session's browser when that changes.
import { isWorkingEvent, type TurnFacts } from "./activity-hook.js";

const ACTIVE_WINDOW_MS = 60_000;
const DEFAULT_INTERVAL_MS = 5000;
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

type LastSeen = ReadonlyMap<string, number>;

/** When each agent was last heard of, after one hook. A main turn that ended with nothing in the background leaves none. */
export function nextLastSeen(seen: LastSeen, hook: AgentHook, nowMs: number): LastSeen {
  if (hook.event === "Stop" && hook.agentId === undefined && !hook.turn.backgroundTasks) return new Map();
  if (!isWorkingEvent(hook.event)) return seen;
  return new Map([...seen, [hook.agentId ?? MAIN_AGENT, nowMs]]);
}

export const stillActive = (seen: LastSeen, nowMs: number): LastSeen => new Map([...seen].filter(([, atMs]) => nowMs - atMs < ACTIVE_WINDOW_MS));

export function createActiveAgents(deps: ActiveAgentsDeps) {
  const now = deps.now ?? Date.now;
  const sessions = new Map<string, LastSeen>();
  const published = new Map<string, { socket: object; count: number }>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const keep = (id: string, seen: LastSeen): void => {
    if (seen.size > 0) sessions.set(id, seen);
    else sessions.delete(id);
  };

  const note = (id: string, hook: AgentHook): void => keep(id, nextLastSeen(sessions.get(id) ?? new Map(), hook, now()));

  const report = (id: string, socket: object): void => {
    const count = sessions.get(id)?.size ?? 0;
    const last = published.get(id);
    if (last?.socket === socket && last.count === count) return;
    published.set(id, { socket, count });
    deps.publish(id, count);
  };

  function tick(): void {
    const nowMs = now();
    [...sessions].forEach(([id, seen]) => keep(id, stillActive(seen, nowMs)));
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
