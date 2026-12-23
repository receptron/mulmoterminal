// A remote cell on screen shows no terminal until the list of hosts has answered (#4239). Who may take the keyboard is
// decided at that moment, from where the keyboard is then: a mark made earlier goes stale as the user moves on.
import { nextTick } from "vue";
import type { Cell } from "../components/gridTabs";
import { mayConnect, remoteHostStatus, type ConfiguredHosts } from "../components/remoteHostStatus";
import { configuredRemoteHosts } from "./configuredRemoteHosts";
import { suppressAttachFocusUntilSettled } from "./sortEntrantFocus";

/** The cell the user last went to (null: a page, no cell in it), and what had the keyboard once that settled. */
type Choice = { uid: number | null; owner: Element | null; settled: boolean };

/** Of the terminals arriving late, the ones that must leave the keyboard where it is. `active` is what has it now. With a
 *  cell enlarged the others are off screen, so only that one can take it. */
export function heldLateArrivals(late: readonly number[], choice: Choice | null, zoomedUid: number | null, active: Element | null): readonly number[] {
  const free = active === null || active === document.body;
  const wanted = zoomedUid ?? choice?.uid ?? null;
  const untouched = choice !== null && choice.uid === wanted && (!choice.settled || choice.owner === active);
  if (wanted !== null && late.includes(wanted) && (free || untouched)) return late.filter((uid) => uid !== wanted);
  if (zoomedUid !== null) return late;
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

export type HostListState = ConfiguredHosts["state"];
/** Null while no remote cell is on screen: the list is asked for only for one. */
export const hostListStateFor = (shown: readonly Cell[]): HostListState | null =>
  shown.some((cell) => cell.remoteHost) ? configuredRemoteHosts().value.state : null;

/** Called before the patch that mounts the terminals the answer lets connect; holds, for that patch, those that must not
 *  take the keyboard. */
export function holdLateArrivals(shown: readonly Cell[], choice: Choice | null, zoomedUid: number | null): void {
  const hosts = configuredRemoteHosts().value;
  // A host that is gone gets a notice, not a terminal.
  const late = shown.filter((cell) => cell.remoteHost && mayConnect(remoteHostStatus(cell.remoteHost, hosts))).map((cell) => cell.uid);
  suppressAttachFocusUntilSettled(heldLateArrivals(late, choice, zoomedUid, document.activeElement));
}
