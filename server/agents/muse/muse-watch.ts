// Which muse session belongs to a muse that we started. muse writes it down with the first prompt, which can be hours away,
// so the look goes on until it is cancelled: whose it is comes from the process its log names, not from when it appeared.
//
// Where a log names none, or this machine cannot list processes, only the sole new session of the first seconds is taken
// (#1533). What is taken is PERSISTED, and a wrong one is what every cold reconnect then resumes: in doubt, nothing is.
import { mapConcurrent } from "../../infra/async/mapConcurrent.js";
import { museLogsIn, snapshotMuseSessions } from "./muse-session.js";
import { readMuseStart, type MuseStart } from "./muse-start.js";

/** Null when it cannot be told now, "over" when the agent is gone. */
export type StarterAnswer = ((start: MuseStart) => boolean) | "over" | null;

export interface MuseWatch {
  /** What belongs to a session already, asked anew each time: a resume can take one while the look goes on. */
  taken: () => ReadonlySet<string>;
  claim: (id: string) => void;
  isCancelled: () => boolean;
  /** Without one, the session goes on in tmux: nothing is guessed for it. */
  hasTerminal: () => boolean;
  startedByOwn: () => Promise<StarterAnswer>;
  /** Whether this machine can answer that at all. */
  canTellStarter: boolean;
}

export interface MuseWatchTiming {
  guessForMs: number;
  intervalMs: number;
  laterIntervalMs: number;
  lostIntervalMs: number;
}

const TIMING: MuseWatchTiming = { guessForMs: 15_000, intervalMs: 500, laterIntervalMs: 3000, lostIntervalMs: 10_000 };

const LOGS_AT_ONCE = 8;
// A log that is being written may name its process a moment later; one of an older muse never will.
const NAMELESS_READS = 5;
// With nothing to ask about, the agent may still have ended: its terminal stays open for a shell that the user has beside it.
const LOOKS_PER_CHECK = 20;

interface Found {
  id: string;
  isGuess: boolean;
}

interface LogRead {
  start: MuseStart | null | undefined;
  namelessReads: number;
}

class MuseLook {
  private readonly reads = new Map<string, LogRead>();
  // Who began a session does not change, so another's is asked about once.
  private readonly anothers = new Set<string>();
  private looks = 0;

  constructor(
    private readonly cwd: string,
    private readonly before: ReadonlySet<string>,
    private readonly watch: MuseWatch,
  ) {}

  async find(mayGuess: boolean): Promise<Found | "over" | "taken" | undefined> {
    if (!this.watch.canTellStarter) return mayGuess ? this.guessAmong([...(await snapshotMuseSessions(this.cwd))], () => true) : undefined;
    const logs = await museLogsIn(this.cwd);
    // The taken ones too: when the first of ours is another's by now, a later one is not taken in its place.
    const open = [...logs.keys()].filter((id) => !this.anothers.has(id));
    await mapConcurrent(open, LOGS_AT_ONCE, (id) => this.read(id, logs.get(id) ?? null));
    const own = await this.ownAmong(open);
    if (own === "over") return own;
    if (own === null || !open.every((id) => this.isSettled(id))) return undefined;
    if (own === undefined) return mayGuess ? this.guessAmong([...logs.keys()], (id) => this.reads.get(id)?.start === null) : undefined;
    return this.watch.taken().has(own) ? "taken" : { id: own, isGuess: false };
  }

  // Until then it may be the first of ours. muse itself drops a session whose log is gone when it starts.
  private isSettled(id: string): boolean {
    const read = this.reads.get(id);
    return read !== undefined && (Boolean(read.start) || read.namelessReads >= NAMELESS_READS);
  }

  private async read(id: string, log: string | null): Promise<void> {
    if (this.isSettled(id) || this.watch.isCancelled()) return;
    const start = log === null ? undefined : await readMuseStart(log);
    this.reads.set(id, { start, namelessReads: (this.reads.get(id)?.namelessReads ?? 0) + (start === null ? 1 : 0) });
  }

  // The first one: a second session that our muse begins itself comes later.
  private async ownAmong(open: readonly string[]): Promise<string | "over" | null | undefined> {
    const named = open.flatMap((id) => {
      const start = this.reads.get(id)?.start;
      return start ? [{ id, start }] : [];
    });
    this.looks += 1;
    if (named.length === 0 && this.watch.hasTerminal() && this.looks % LOOKS_PER_CHECK !== 0) return undefined;
    if (this.watch.isCancelled()) return null;
    const answer = await this.watch.startedByOwn();
    if (answer === null || answer === "over") return answer;
    named.filter(({ start }) => !answer(start)).forEach(({ id }) => this.anothers.add(id));
    return named.filter(({ start }) => answer(start)).sort((a, b) => a.start.recordedAtMs - b.start.recordedAtMs)[0]?.id;
  }

  private guessAmong(ids: readonly string[], isNameless: (id: string) => boolean): Found | undefined {
    const taken = this.watch.taken();
    const fresh = ids.filter((id) => !this.before.has(id) && !taken.has(id));
    const [sole] = fresh;
    return sole !== undefined && fresh.length === 1 && isNameless(sole) ? { id: sole, isGuess: true } : undefined;
  }
}

const waitOf = (timing: MuseWatchTiming, isEarly: boolean, hasTerminal: boolean): number => {
  if (isEarly) return timing.intervalMs;
  return hasTerminal ? timing.laterIntervalMs : timing.lostIntervalMs;
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms).unref());

export async function watchForMuseSession(
  cwd: string,
  before: ReadonlySet<string>,
  watch: MuseWatch,
  timing: MuseWatchTiming = TIMING,
): Promise<string | null> {
  const guessUntil = Date.now() + timing.guessForMs;
  const isEarly = () => Date.now() < guessUntil;
  const mayGuess = () => isEarly() && watch.hasTerminal();
  const look = new MuseLook(cwd, before, watch);
  while (!watch.isCancelled() && (isEarly() || watch.canTellStarter)) {
    const found = await look.find(mayGuess());
    // A pane is known as the agent's only a moment after the start.
    if (found === "taken" || (found === "over" && !isEarly())) return null;
    // From here to the claim nothing may be awaited: another look, or the end of this one, could come between.
    const isStillGood = (it: Found) => !watch.taken().has(it.id) && (!it.isGuess || mayGuess());
    if (typeof found === "object" && !watch.isCancelled() && isStillGood(found)) {
      watch.claim(found.id);
      return found.id;
    }
    await pause(waitOf(timing, isEarly(), watch.hasTerminal()));
  }
  return null;
}
