// Which running sessions have reported nothing for a while (#4387), told to each session's browser when it changes.
// A report is a hook, or a record codex adds to its rollout. Terminal output is not one: an agent's
// spinner writes for as long as it waits.
import { QUIET_AFTER_MINUTES } from "../../../common/quietFrame.js";

const MS_PER_MINUTE = 60_000;
const QUIET_AFTER_MS = QUIET_AFTER_MINUTES * MS_PER_MINUTE;
const DEFAULT_INTERVAL_MS = 5000;

export interface QuietWatchDeps {
  /** Every live session, with its browser's socket or null when none is attached. */
  liveSessions: () => ReadonlyMap<string, object | null>;
  /** It goes on in tmux though its terminal here is gone. */
  runsUnopened: (id: string) => boolean;
  /** Whether it reads as running. Only then is it called quiet: its status reaches the browser another way, so a
   *  turn could otherwise start there with the silence of the idle time before it. */
  isRunning: (id: string) => boolean;
  publish: (id: string, quiet: boolean) => void;
  now?: () => number;
  intervalMs?: number;
}

export function createQuietWatch(deps: QuietWatchDeps) {
  // Not the wall clock, which can be set back.
  const now = deps.now ?? (() => performance.now());
  const lastReportAt = new Map<string, number>();
  const published = new Map<string, { socket: object; quiet: boolean }>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const tell = (id: string, socket: object | null | undefined, nowMs: number): void => {
    if (!socket) {
      published.delete(id);
      return;
    }
    const quiet = deps.isRunning(id) && nowMs - (lastReportAt.get(id) ?? nowMs) >= QUIET_AFTER_MS;
    const last = published.get(id);
    if (last?.socket === socket && last.quiet === quiet) return;
    published.set(id, { socket, quiet });
    deps.publish(id, quiet);
  };

  // Told at once: left to the next tick, the mark would outlive the silence.
  // One heard of late never moves the count back, and starts it at now for a session not seen before.
  const note = (id: string, agoMs = 0): void => {
    const nowMs = now();
    lastReportAt.set(id, Math.max(lastReportAt.get(id) ?? nowMs, nowMs - agoMs));
    tell(id, deps.liveSessions().get(id), nowMs);
  };

  function tick(): void {
    const nowMs = now();
    const live = deps.liveSessions();
    [...published.keys()].filter((id) => !live.has(id)).forEach((id) => published.delete(id));
    [...lastReportAt.keys()].filter((id) => !live.has(id) && !deps.runsUnopened(id)).forEach((id) => lastReportAt.delete(id));
    live.forEach((socket, id) => {
      // First seen, after a restart included: when it last reported is not known, so it counts from here.
      if (!lastReportAt.has(id)) lastReportAt.set(id, nowMs);
      tell(id, socket, nowMs);
    });
  }

  function start(): void {
    if (timer === null) timer = setInterval(tick, deps.intervalMs ?? DEFAULT_INTERVAL_MS);
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  // Exists so "an ended session frees its record" is tested rather than asserted.
  const trackedSessionCount = (): number => lastReportAt.size;

  return { note, tick, start, stop, trackedSessionCount };
}
