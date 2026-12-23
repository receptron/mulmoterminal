// A remote cell on screen shows no terminal until the list of hosts has answered (#4239). Who may take the keyboard is
// decided at that moment, from where the keyboard is then: a mark made earlier goes stale as the user moves on.
import { nextTick, watch, type Ref } from "vue";
import type { Cell } from "../components/gridTabs";
import { configuredRemoteHosts } from "./configuredRemoteHosts";
import { suppressAttachFocusUntilSettled } from "./sortEntrantFocus";

/** The cell the user last went to (null: a page or a view, no cell in it), and what had the keyboard once that settled. */
type Choice = { uid: number | null; owner: Element | null; settled: boolean };

const hasKeyboard = (element: Element | null): element is Element => element !== null && element !== document.body;

/** Of the terminals arriving late, the ones that must leave the keyboard where it is. `active` is what has it now. */
export function heldLateArrivals(late: readonly number[], choice: Choice | null, active: Element | null): readonly number[] {
  const free = !hasKeyboard(active);
  const untouched = choice !== null && (!choice.settled || choice.owner === active);
  const wanted = choice?.uid ?? null;
  if (wanted !== null && late.includes(wanted) && (free || untouched)) return late.filter((uid) => uid !== wanted);
  // The button of a page that shows nothing else to type in: the page was turned for one of these.
  const onlyPressed = untouched && wanted === null && active?.closest("[data-uid]") === null;
  return free || onlyPressed ? [] : late;
}

export function useKeyboardChoice() {
  let choice: Choice | null = null;
  /** The user goes to `uid`. Called once the focus it asks for is queued, so that focus counts as part of it. */
  const choose = (uid: number | null): void => {
    const made: Choice = { uid, owner: null, settled: false };
    choice = made;
    void nextTick(() => Object.assign(made, { owner: document.activeElement, settled: true }));
  };
  /** The cell gone to in the patch now pending. */
  const goingTo = (): number | null => (choice?.settled === false ? choice.uid : null);
  return { choose, goingTo, current: (): Choice | null => choice };
}
export type KeyboardChoice = ReturnType<typeof useKeyboardChoice>;

/** Holds the late arrivals for the patch that mounts them. The list is asked for only when a remote cell is on screen. */
export function useLateRemoteFocus(displayCells: Ref<Cell[]>, choice: KeyboardChoice): void {
  const remotes = (): Cell[] => displayCells.value.filter((cell) => cell.remoteHost);
  watch(
    () => (remotes().length === 0 ? null : configuredRemoteHosts().value.state),
    (state, before) => {
      if (before !== "loading" || state === null) return;
      const late = remotes().map((cell) => cell.uid);
      suppressAttachFocusUntilSettled(heldLateArrivals(late, choice.current(), document.activeElement));
    },
    { flush: "pre" },
  );
}
