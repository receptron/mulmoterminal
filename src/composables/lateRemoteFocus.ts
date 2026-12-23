// A remote cell on screen shows no terminal until the list of hosts has answered (#4239), and that terminal focuses itself as
// it attaches. Whether it may is decided when the answer comes, from what has the keyboard then and not from what the user
// asked for before: such marks go stale as the user moves on.
import { ref, watch, type Ref } from "vue";
import type { Cell } from "../components/gridTabs";
import { mayConnect, remoteHostStatus, type RemoteHostStatus } from "../components/remoteHostStatus";
import { collectionTerminalClaim } from "./collectionTerminalClaim";
import { configuredRemoteHosts } from "./configuredRemoteHosts";
import { suppressAttachFocusUntilSettled, tileUidOf } from "./sortEntrantFocus";

const TERMINAL_INPUT = ".xterm-helper-textarea";

type Keyboard = {
  active: Element | null;
  zoomedUid: number | null;
  /** Only the enlarged cell's terminal is on screen: not in the filmstrip, nor while a collection shows another one's. */
  othersOffScreen: boolean;
};

/** Whether the user can be using what has the keyboard. Everything is taken to be in use but the terminal of a cell behind
 *  the enlarged one. */
export function keyboardInUse({ active, zoomedUid, othersOffScreen }: Keyboard): boolean {
  if (active === null || active === document.body) return false;
  if (!active.matches(TERMINAL_INPUT)) return true;
  const tile = tileUidOf(active);
  return !othersOffScreen || zoomedUid === null || tile === null || tile === zoomedUid;
}

/** Of the terminals arriving late, the ones that must leave the keyboard where it is. `wentTo` only says which of them has it
 *  when it is free, so one that is out of date takes it from nobody. */
export function heldLateArrivals(late: readonly number[], keyboard: Keyboard, wentTo: number | null): readonly number[] {
  if (keyboardInUse(keyboard)) return late;
  const wanted = keyboard.zoomedUid ?? wentTo;
  if (wanted !== null && late.includes(wanted)) return late.filter((uid) => uid !== wanted);
  return keyboard.zoomedUid === null ? [] : late;
}

const statusOf = (host: string): RemoteHostStatus => remoteHostStatus(host, configuredRemoteHosts().value);

// On the page tabs, a cell's enlarge button and the roster rows.
const GOES_TO_CELL = "[data-goes-to-cell]";

/** The control just used to go to `cells` lets the keyboard go when one of them waits, for the terminal it was used for.
 *  Called when it is used: one that only has focus may be used next. `tile` is the cell it belongs to, null for a page's. */
export function letGoOfControl(cells: readonly Cell[], tile: number | null): void {
  const { activeElement } = document;
  if (!(activeElement instanceof HTMLElement) || !activeElement.matches(GOES_TO_CELL) || tileUidOf(activeElement) !== tile) return;
  if (cells.some((cell) => cell.remoteHost && statusOf(cell.remoteHost) === "pending")) activeElement.blur();
}

/** The cell last gone to. While it waits for its host, the terminals of the page it turns to leave the keyboard for it. */
export function useWentTo(cells: () => readonly Cell[]) {
  const wentTo = ref<number | null>(null);
  const goingTo = (uid: number): void => {
    wentTo.value = uid;
    const host = cells().find((cell) => cell.uid === uid)?.remoteHost;
    if (host && statusOf(host) === "pending") {
      suppressAttachFocusUntilSettled(
        cells()
          .map((cell) => cell.uid)
          .filter((other) => other !== uid),
      );
    }
  };
  return { wentTo, goingTo };
}

/** Before the patch that mounts the terminals the answer lets connect, holds those that must not take the keyboard. */
export function useLateRemoteFocus(
  shown: Ref<Cell[]>,
  zoomedUid: Readonly<Ref<number | null>>,
  rosterLayout: () => boolean,
  wentTo: Readonly<Ref<number | null>>,
): void {
  // Null while no remote cell is on screen: the list is asked for only for one.
  const hosts = () => (shown.value.some((cell) => cell.remoteHost) ? configuredRemoteHosts().value.state : null);
  watch(
    hosts,
    (after, before) => {
      if (before !== "loading" || after === "loading") return;
      const late = shown.value.filter((cell) => cell.remoteHost && mayConnect(statusOf(cell.remoteHost))).map((cell) => cell.uid);
      const othersOffScreen = rosterLayout() && collectionTerminalClaim.value === null;
      suppressAttachFocusUntilSettled(heldLateArrivals(late, { active: document.activeElement, zoomedUid: zoomedUid.value, othersOffScreen }, wentTo.value));
    },
    { flush: "pre" },
  );
}
