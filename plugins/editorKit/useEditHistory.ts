import { computed, nextTick, shallowRef, type Ref } from "vue";
import { canRedo, canUndo, mapHistory, recordEdit, redoEdit, startHistory, undoEdit, type EditHistory } from "./editHistory";
import { historyStepOf, isTypingTarget, pressFocusesItself, type HistoryStep } from "./historyKeys";

export interface EditHistoryBinding<T> {
  /** Put a state the history stepped to back on the card, and save it (the step is not recorded again). */
  restore: (state: T) => void;
  /** Whether two kept states are the same edit; identity when absent. */
  same?: (a: T, b: T) => boolean;
}

/** An editor card's undo and redo. `record` at every save; bind `onKey` to the card's keydown and
 *  `focusOnPress` to its capture-phase pointerdown, with the card focusable (`tabindex="-1"`) so only
 *  the card in use answers. */
export function useEditHistory<T>(initial: T | null, card: Ref<HTMLElement | null>, binding: EditHistoryBinding<T>) {
  const history = shallowRef<EditHistory<T> | null>(initial === null ? null : startHistory(initial));
  const undoable = computed(() => history.value !== null && canUndo(history.value));
  const redoable = computed(() => history.value !== null && canRedo(history.value));

  /** Rewrite every kept state, where it stands, and return the present: for what the card settles by itself. */
  function rewrite(change: (state: T) => T): T | null {
    if (!history.value) return null;
    history.value = mapHistory(history.value, change);
    return history.value.present;
  }

  function record(state: T) {
    if (history.value) history.value = recordEdit(history.value, state, binding.same ? { same: binding.same } : {});
  }

  // The button pressed may now be disabled or gone, which drops focus to the page (Chromium), and the
  // next Cmd+Z would then reach nothing: the card takes it back.
  async function keepFocusOnCard() {
    await nextTick();
    const root = card.value?.getRootNode();
    const active = root instanceof Document || root instanceof ShadowRoot ? root.activeElement : null;
    const lost = !card.value?.contains(active) || (active instanceof HTMLButtonElement && active.disabled);
    if (card.value && lost) card.value.focus({ preventScroll: true });
  }

  function step(direction: HistoryStep) {
    if (!history.value) return;
    const moved = direction === "undo" ? undoEdit(history.value) : redoEdit(history.value);
    if (moved === history.value) return;
    history.value = moved;
    binding.restore(moved.present);
    void keepFocusOnCard();
  }

  // A press anywhere on the card brings the keys to it. A surface that prevents its press's default
  // (for a drag) also stops the browser moving focus, so the card takes it, unless the press landed
  // on something that takes focus of its own.
  function focusOnPress(event: PointerEvent) {
    if (card.value && !pressFocusesItself(event.target)) card.value.focus({ preventScroll: true });
  }

  function onKey(event: KeyboardEvent) {
    const { key, metaKey, ctrlKey, shiftKey, altKey } = event;
    const direction = historyStepOf({ key, metaKey, ctrlKey, shiftKey, altKey, inField: isTypingTarget(event.target) });
    if (direction === null) return;
    event.preventDefault();
    step(direction);
  }

  return { record, rewrite, step, undoable, redoable, onKey, focusOnPress, keepFocusOnCard };
}
