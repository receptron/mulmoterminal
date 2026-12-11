// The grid's cell order and everything it reads: each cell's status and when it got there, each
// directory's priority, and the user's own orders. The ONE ordering both the grid and the cockpit
// roster read, so the two can't drift (#720).
import { computed, type ComputedRef, type Ref } from "vue";
import { orderKeysOf } from "../../common/gridOrder";
import { orderCells, type Cell, type GridState } from "../components/gridTabs";
import type { AttentionStatus } from "../components/attentionStatus";
import { useGridCellStatus } from "./useGridCellStatus";
import { useDirPriorities } from "./useDirConfig";
import { useGridOrders } from "./useAppConfig";

export interface GridCellOrder {
  /** Every cell's status, including cells on pages that aren't mounted. */
  statusForSort: ComputedRef<Record<number, AttentionStatus>>;
  /** Which cells read as working only because of background tasks (#3977), for their wording. */
  inBackground: ComputedRef<Record<number, boolean>>;
  /** The whole list in the chosen order. */
  orderedCells: ComputedRef<Cell[]>;
  /** Hand-moving is offered when the order has no keys: "manual", and a user order the config no
   *  longer has (it orders as manual until the entry comes back). */
  reorderable: ComputedRef<boolean>;
  /** `state`'s cells in its own order, for a state not yet on screen. */
  orderOf: (state: GridState) => Cell[];
}

export function useGridOrder(state: Ref<GridState>, localCells: Ref<readonly Cell[]>, statusByUid: Readonly<Record<number, AttentionStatus>>): GridCellOrder {
  const {
    status: statusForSort,
    since,
    inBackground,
  } = useGridCellStatus(
    computed(() => state.value.cells),
    localCells,
    statusByUid,
  );
  const gridOrders = useGridOrders();
  // "priority" ranks cells by their directory's orderPriority, so like the status above it needs
  // a value for cells on pages that aren't mounted — hence the whole cwd set, not per-cell.
  const cellCwds = computed(() => [...new Set(localCells.value.map((c) => c.cwd).filter((c): c is string => !!c))]);
  const { priorities: priorityByCwd } = useDirPriorities(cellCwds);
  const orderOf = (of: GridState): Cell[] =>
    orderCells(of.cells, statusForSort.value, of.sortMode, priorityByCwd.value, { gridOrders: gridOrders.value, sinceByUid: since.value });
  return {
    statusForSort,
    inBackground,
    orderedCells: computed(() => orderOf(state.value)),
    reorderable: computed(() => orderKeysOf(state.value.sortMode, gridOrders.value).length === 0),
    orderOf,
  };
}
