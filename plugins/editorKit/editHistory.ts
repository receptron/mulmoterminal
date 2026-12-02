// What an editor can undo and redo: the states it KEPT (the ones it saved), oldest first. A drag is
// one step, since only its end is kept. Pure; a state is compared by identity, so an editor that
// builds a new object for every change records each one, and a commit that changed nothing records
// nothing.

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

/** A new state kept: what was there goes back one step, and what had been undone is gone. */
export function recordEdit<T>(history: EditHistory<T>, next: T, limit = EDIT_HISTORY_LIMIT): EditHistory<T> {
  if (next === history.present) return history;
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
