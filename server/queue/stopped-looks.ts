// Which of the issues whose implementer stopped are looked at on GitHub now (#4308). They stay for as long as the user leaves
// them, so there can be many: each is asked about seldom, and only a few in one pass.
import type { QueuedIssue } from "../../common/issueQueue.js";

export const STOPPED_LOOK_INTERVAL_MS = 600_000;
export const MAX_LOOKS_A_PASS = 8;

const hasStopped = ({ held }: QueuedIssue): boolean => held === "session-ended" || held === "closed-unmerged";

export type StoppedLooks = (items: ReadonlyMap<string, QueuedIssue>) => QueuedIssue[];

/** The ones whose turn it is, those that have waited longest first, and noted as looked at. */
export function createStoppedLooks(now: () => number): StoppedLooks {
  let lookedAtMs: ReadonlyMap<string, number> = new Map();
  return (items) => {
    const stopped = [...items].filter(([, item]) => hasStopped(item));
    const last = (key: string): number => lookedAtMs.get(key) ?? -Infinity;
    const due = stopped
      .filter(([key]) => now() - last(key) >= STOPPED_LOOK_INTERVAL_MS)
      .sort(([a], [b]) => (last(a) < last(b) ? -1 : Number(last(a) > last(b))))
      .slice(0, MAX_LOOKS_A_PASS);
    const known = stopped.flatMap(([key]): [string, number][] => (lookedAtMs.has(key) ? [[key, last(key)]] : []));
    lookedAtMs = new Map([...known, ...due.map(([key]): [string, number] => [key, now()])]);
    return due.map(([, item]) => item);
  };
}
