// Pure transforms for the restart-persisted attention state (see ACTIVITY_STATE_FILE in
// registry.ts). Split out so the snapshot/restore rules are unit-testable. BOTH `working` and
// `waiting` (blocked/done) are persisted so a server restart (e.g. a --watch hot reload)
// doesn't drop a live session to idle. A restored `working` self-corrects: the session's
// next Stop hook clears it, and where the turn finished while no server listened, the agent's own
// record does when the session is attached again (finished-while-down.ts: claude and codex). An idle session is kept
// for its change time alone, so a grid ordered by that time comes back in the same order.

import { isRecord } from "../../../common/isRecord.js";
import { changedAtOf } from "../../../common/activityChangedAt.js";
import { readOpenDialogs, type OpenDialog } from "./open-dialogs.js";

export interface RestartActivity {
  working?: boolean;
  waiting?: boolean;
  event?: string | null;
  at?: number;
  background?: number;
  unawaited?: number;
  resultPending?: boolean;
  dialogs?: readonly OpenDialog[];
  presumedIdle?: boolean;
}

export interface PersistedActivity {
  working: boolean;
  waiting: boolean;
  event: string | null;
  // When the activity last changed, kept so a restart does not move it to the restart's time. Absent
  // in a file written before it was kept, which reads as "not known".
  at?: number;
  // Background tasks the last turn left running (#3977). Absent when none: the tmux-hosted agent
  // keeps running across a server restart, and so does its background work.
  background?: number;
  // Tasks that run on with nobody waiting for them (#4386), which a reap would kill. Absent when none.
  unawaited?: number;
  // The end of its last turn is still to be told (#4386). Absent when not.
  resultPending?: true;
  // The dialogs it is stopped on (#4225): the agent does not announce one again. Absent when none.
  dialogs?: readonly OpenDialog[];
  // Idle by the agent's own record alone (presumed-idle.ts). Absent when not.
  presumedIdle?: true;
}

const persistedAt = (value: unknown): { at?: number } => {
  const at = changedAtOf(value);
  return at === null ? {} : { at };
};

const isTaskCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

const persistedBackground = (value: unknown): { background?: number } => (isTaskCount(value) ? { background: value } : {});

const persistedUnawaited = (value: unknown): { unawaited?: number } => (isTaskCount(value) ? { unawaited: value } : {});

const persistedPending = (value: unknown): { resultPending?: true } => (value === true ? { resultPending: true } : {});

const persistedDialogs = (value: unknown): { dialogs?: readonly OpenDialog[] } => {
  const dialogs = readOpenDialogs(value);
  return dialogs.length === 0 ? {} : { dialogs };
};

const persistedPresumption = (value: unknown): { presumedIdle?: true } => (value === true ? { presumedIdle: true } : {});

const holdsDialog = (a: RestartActivity): boolean => (a.dialogs?.length ?? 0) > 0;

// An idle session with no known time carries nothing a restart would lose.
const worthPersisting = (a: RestartActivity): boolean =>
  !!a.working || !!a.waiting || !!a.background || !!a.unawaited || holdsDialog(a) || !!a.presumedIdle || changedAtOf(a.at) !== null;

// The sessions to persist across a restart: those that are working OR waiting (blocked/done), and
// idle ones whose change time is known, minus hidden translation workers (they flag waiting
// internally but must never surface, and their activity is deleted on cleanup without a re-persist).
export function buildActivitySnapshot(
  entries: Iterable<readonly [string, RestartActivity]>,
  isHidden: (id: string) => boolean,
): Record<string, PersistedActivity> {
  const snapshot: Record<string, PersistedActivity> = {};
  for (const [id, a] of entries) {
    if (worthPersisting(a) && !isHidden(id))
      snapshot[id] = {
        working: !!a.working,
        waiting: !!a.waiting,
        event: a.event ?? null,
        ...persistedAt(a.at),
        ...persistedBackground(a.background),
        ...persistedUnawaited(a.unawaited),
        ...persistedPending(a.resultPending),
        ...persistedDialogs(a.dialogs),
        ...persistedPresumption(a.presumedIdle),
      };
  }
  return snapshot;
}

// A reap does not persist (it also runs as ptys exit on shutdown, which would wipe the times a
// restart needs), so an idle entry this instance never owned outlives its cell: keep only the newest.
export const IDLE_ACTIVITY_KEEP_MAX = 200;

const isIdle = (a: PersistedActivity): boolean => !a.working && !a.waiting && !a.background && !a.unawaited && !holdsDialog(a) && !a.presumedIdle;

/** `entries` with at most `max` idle ones, the newest `at` kept. Every other entry is
 *  always kept: those are what a restart must not lose. */
export function boundIdleActivity(entries: Record<string, PersistedActivity>, max: number = IDLE_ACTIVITY_KEEP_MAX): Record<string, PersistedActivity> {
  const idleNewestFirst = Object.entries(entries)
    .filter(([, a]) => isIdle(a))
    .sort(([, a], [, b]) => (b.at ?? 0) - (a.at ?? 0));
  const dropped = new Set(idleNewestFirst.slice(Math.max(0, max)).map(([id]) => id));
  return Object.fromEntries(Object.entries(entries).filter(([id]) => !dropped.has(id)));
}

// Merge this instance's snapshot of the sessions IT owns onto whatever is currently on disk,
// leaving entries owned by another instance untouched. The file is shared by every server
// rooted at the same MULMOTERMINAL_HOME, so writing a full in-memory snapshot would drop the
// other instance's sessions (they're not in this map) and revive ones it already cleared.
// Owned ids present in `owned` are written; owned ids still tracked but absent from it (hidden, or
// idle with no time) are removed; every foreign id on disk is preserved as-is.
//
// An owned id no longer tracked was forgotten by a reap, which only forgets an idle session. Its
// change time is what a restart needs to order the grid, so its disk entry stays, as idle.
export function mergeOwnedActivity(
  onDisk: Record<string, PersistedActivity>,
  owned: Record<string, PersistedActivity>,
  ids: { isOwned: (id: string) => boolean; isTracked: (id: string) => boolean },
): Record<string, PersistedActivity> {
  const merged: Record<string, PersistedActivity> = {};
  for (const [id, a] of Object.entries(onDisk)) {
    if (!ids.isOwned(id)) merged[id] = a;
    else if (!ids.isTracked(id) && changedAtOf(a.at) !== null) merged[id] = { working: false, waiting: false, event: a.event, ...persistedAt(a.at) };
  }
  for (const [id, a] of Object.entries(owned)) merged[id] = a;
  return merged;
}

// Parse a persisted snapshot back into activity records, dropping anything that isn't a valid
// session id / well-formed entry (a corrupt/tampered file must not smuggle entries into the map).
export function parseActivityState(raw: unknown, isValidId: (id: string) => boolean): Array<{ id: string } & PersistedActivity> {
  if (!isRecord(raw)) return [];
  const out: Array<{ id: string } & PersistedActivity> = [];
  for (const [id, v] of Object.entries(raw)) {
    if (!isValidId(id) || !isRecord(v)) continue;
    out.push({
      id,
      working: v.working === true,
      waiting: v.waiting === true,
      event: typeof v.event === "string" ? v.event : null,
      ...persistedAt(v.at),
      ...persistedBackground(v.background),
      ...persistedUnawaited(v.unawaited),
      ...persistedPending(v.resultPending),
      ...persistedDialogs(v.dialogs),
      ...persistedPresumption(v.presumedIdle),
    });
  }
  return out;
}
