// What an editor can undo and redo: the states it KEPT (the ones it saved), oldest first. A drag is
// one step, since only its end is kept. Pure; a state is compared by identity unless the editor
// passes `same`, so a save that changed nothing records nothing.

/** How many kept states an editor can go back through. */
export const EDIT_HISTORY_LIMIT = 100;

export interface EditHistory<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
}

export function startHistory<T>(present: T): EditHistory<T> {
  return { past: [], present, future: [] };
}

/** Every kept state rewritten by `rewrite`, where they stand: for a state the card settles by itself
 *  (not one the user made), so the user's own steps stay undoable around it. */
export function mapHistory<T>(history: EditHistory<T>, rewrite: (state: T) => T): EditHistory<T> {
  return { past: history.past.map(rewrite), present: rewrite(history.present), future: history.future.map(rewrite) };
}

export interface RecordOptions<T> {
  limit?: number;
  /** Whether two states are the same edit; identity unless the editor says otherwise. */
  same?: (a: T, b: T) => boolean;
}

/** A new state kept: what was there goes back one step, and what had been undone is gone. */
export function recordEdit<T>(history: EditHistory<T>, next: T, { limit = EDIT_HISTORY_LIMIT, same = Object.is }: RecordOptions<T> = {}): EditHistory<T> {
  if (same(next, history.present)) return history;
  return { past: [...history.past, history.present].slice(-limit), present: next, future: [] };
}

export function undoEdit<T>(history: EditHistory<T>): EditHistory<T> {
  const previous = history.past.at(-1);
  if (history.past.length === 0 || previous === undefined) return history;
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
}

export function redoEdit<T>(history: EditHistory<T>): EditHistory<T> {
  const [next, ...rest] = history.future;
  if (history.future.length === 0 || next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future: rest };
}

export const canUndo = <T>(history: EditHistory<T>): boolean => history.past.length > 0;
export const canRedo = <T>(history: EditHistory<T>): boolean => history.future.length > 0;
