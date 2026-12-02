// The number a grid cell is shown by (`#3`), for a label that starts from a slot key. The key names
// the cell by its id, and only the grid knows which number that cell has now, so the grid registers
// the lookup while it is mounted; with no grid there is no number to give.
import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { uidOfSlotKey } from "../components/cellSlotKey";
import type { GridState } from "../components/gridTabs";

type NumberOfSlot = (key: string) => number | null;

const none: NumberOfSlot = () => null;
let numberOfSlot: NumberOfSlot = none;

/** `#3` for a grid cell's slot key, or null for any other key and when no grid is mounted. */
export function cellNumberLabel(key: string): string | null {
  const n = numberOfSlot(key);
  return n === null ? null : `#${n}`;
}

/** Answer cell numbers with `lookup` until the returned function withdraws it. */
export function registerCellSlotNumbers(lookup: NumberOfSlot): () => void {
  numberOfSlot = lookup;
  return () => {
    if (numberOfSlot === lookup) numberOfSlot = none;
  };
}

/** Registered by the grid while it is mounted. */
export function useCellSlotNumbers(state: Ref<GridState>): void {
  let withdraw: (() => void) | null = null;
  onMounted(() => (withdraw = registerCellSlotNumbers((key) => uidOfSlotKey(state.value.cells, key))));
  onBeforeUnmount(() => withdraw?.());
}
