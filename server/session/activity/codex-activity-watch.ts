// Tail a live codex session's rollout and report each turn boundary it appends.
//
// Polling, not fs.watch: the rollout lives under the user's profile, and on Windows a
// watch opened on an 8.3 short path makes libuv abort() the whole process — uncatchable
// by try/catch, on("error"), or uncaughtException. codex flushes each record immediately
// (measured at 0.5 ms), so a one-second poll costs a negligible amount of detection lag
// and none of that risk.
//
// Every dependency is injected so the loop can be driven with fakes: the real one reads
// the filesystem and mutates session flags, neither of which a test should need.

import { nextReadRange, takeCompleteLines, timedTurnBoundaries, type CodexTurnBoundary, type TimedTurnBoundary } from "../../agents/codex/codex-activity.js";

export const CODEX_ACTIVITY_POLL_MS = 1000;

export interface CodexActivityDeps {
  /** Byte length of the rollout, or null while it doesn't exist yet. */
  fileSize: () => Promise<number | null>;
  /** The rollout's bytes in [from, to), or null when it does not hold all of them. */
  readSlice: (from: number, to: number) => Promise<string | null>;
  /** Something was added to the rollout. Before the boundaries in it are reported. */
  onAppended?: () => void;
  /** Reattach only: what the rollout already holds is passed over from here. All that comes later is read. */
  onSkipping?: () => void;
  onBoundary: (boundary: CodexTurnBoundary, atMs: number | null) => void;
  /** Reattach only: the turn the skipped content ends on is over. Not a boundary to act on again, but what
   *  was open in that turn is over with it. */
  onSkippedEnd?: (boundary: CodexTurnBoundary, atMs: number | null) => void;
  /** False once the session's pty is gone — the loop stops on the next tick. */
  isAlive: () => boolean;
  /** Resume only: skip what the rollout already holds. A fresh session starts at 0 so its
   *  first turn isn't missed; a resumed one would otherwise REPLAY every past turn and
   *  leave the cell flagged from history rather than from what is happening now. */
  startAtEnd: boolean;
  /** Reattach only (with startAtEnd): if the skipped content leaves a turn OPEN — its last
   *  boundary is a start without an end — report that one boundary before tailing. The
   *  process behind a reattach is still RUNNING, so an open turn is current fact, not
   *  history: without this a server restarted mid-turn shows an idle cell until the turn's
   *  END arrives (#1538 review). A trailing COMPLETED stays unreported — re-flagging a
   *  days-old finish is the replay startAtEnd exists to prevent. And it must stay false
   *  for a cold resume, where the process is NEW: a trailing start there means the OLD
   *  process died mid-turn, and the resumed one is idle. */
  restoreOpenTurn?: boolean;
  sleep: (ms: number) => Promise<void>;
}

interface TailState {
  /** All before it has been read. */
  offset: number;
  pending: string;
  heldEnd?: TimedTurnBoundary | undefined;
}

function reportSkipped(deps: CodexActivityDeps, last: TimedTurnBoundary | undefined): void {
  if (!last) return;
  if (last.boundary === "started") deps.onBoundary(last.boundary, last.atMs);
  else deps.onSkippedEnd?.(last.boundary, last.atMs);
}

// The writer is still ALIVE on this path, so the snapshot can land mid-record. Whatever
// follows the last newline is a record still being written: it is carried as the tail's
// pending fragment — parsed once its remainder is flushed — never judged as a line here.
// Both halves of that matter: a torn task_complete judged here would be ignored AND its
// suffix alone is unparseable on the first poll, so the completion would be lost for good
// and a restored working flag would stick until some later turn (#1538 review).
//
// Behind an end, that record can be the start of the next turn, so the end is held until it is whole.
async function skipTo(deps: CodexActivityDeps, offset: number): Promise<TailState | null> {
  const slice = await deps.readSlice(0, offset);
  if (slice === null) return null;
  const { lines, pending } = takeCompleteLines("", slice);
  // The session may have been attached anew meanwhile: what it does now is that watcher's to say.
  if (!deps.isAlive()) return { offset, pending };
  const last = timedTurnBoundaries(lines).at(-1);
  if (pending.trim() && last?.boundary !== "started") return { offset, pending, heldEnd: last };
  reportSkipped(deps, last);
  return { offset, pending };
}

/** Reports the boundaries, and returns the end that is still held: one waits for as long as something behind it is torn. */
function reportLines(
  deps: CodexActivityDeps,
  taken: { lines: string[]; pending: string },
  heldEnd: TimedTurnBoundary | undefined,
): TimedTurnBoundary | undefined {
  const told = timedTurnBoundaries(taken.lines);
  told.forEach(({ boundary, atMs }) => deps.onBoundary(boundary, atMs));
  if (told.length > 0) return undefined;
  // Attached anew meanwhile, what was skipped is the new watcher's to say. What came since is not: it skips that too.
  if (taken.pending.trim() || !deps.isAlive()) return heldEnd;
  reportSkipped(deps, heldEnd);
  return undefined;
}

// Against the SAME offset the tail starts from, so a boundary cannot fall between the
// restore read and the first poll — it is either in [0, offset) and restored, or after
// and tailed.
async function startOfTail(deps: CodexActivityDeps, offset: number): Promise<TailState> {
  if (!deps.restoreOpenTurn || offset === 0) return { offset, pending: "" };
  const skipped = await skipTo(deps, offset);
  if (skipped) return skipped;
  await deps.sleep(CODEX_ACTIVITY_POLL_MS);
  if (!deps.isAlive()) return { offset, pending: "" };
  // Never past where it first was: what is written from there on is news, not history.
  return startOfTail(deps, Math.min(offset, await startingOffset(deps)));
}

async function openTail(deps: CodexActivityDeps): Promise<TailState> {
  const offset = deps.startAtEnd ? await startingOffset(deps) : 0;
  // Not before the offset is known: what is written between the two would be neither passed over nor read.
  if (deps.restoreOpenTurn) deps.onSkipping?.();
  return startOfTail(deps, offset);
}

export async function watchCodexActivity(deps: CodexActivityDeps): Promise<void> {
  let { offset, pending, heldEnd } = await openTail(deps);
  while (deps.isAlive()) {
    await deps.sleep(CODEX_ACTIVITY_POLL_MS);
    if (!deps.isAlive()) return;
    const size = await deps.fileSize();
    if (size === null) continue; // rollout not written yet (codex creates it on the first turn)
    const range = nextReadRange(offset, size);
    if (!range) continue;
    if (range.from === 0 && offset > 0) [offset, pending, heldEnd] = [0, "", undefined]; // the file restarted — what is kept of it is stale
    const slice = await deps.readSlice(range.from, range.to);
    if (slice === null) {
      // It got shorter while it was read: the same place again, at its new size. The end held from before it may no longer be its last.
      heldEnd = undefined;
      continue;
    }
    // Its session may have been closed and opened again during the read. Emptied, the rollout has nothing new.
    if (slice && deps.isAlive()) deps.onAppended?.();
    const taken = takeCompleteLines(pending, slice);
    pending = taken.pending;
    offset = range.to;
    heldEnd = reportLines(deps, taken, heldEnd);
  }
}

// A rollout that doesn't exist yet has no history to skip, so a resume that beat codex to
// the file still starts from 0 and sees its first turn.
const startingOffset = async (deps: CodexActivityDeps): Promise<number> => (await deps.fileSize()) ?? 0;
