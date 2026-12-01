import { BUILT_IN_ORDERS, customOrderMode, customOrderOf, isGridOrderMode, type BuiltInOrder, type GridOrder } from "../../common/gridOrder";
import type { SortMode } from "./gridTabs";

// What the toolbar's ordering control shows for each mode. Split out of the .vue so the list and
// the icons are directly testable — the menu is the only way to reach "priority", so a mode missing
// from it would strand the feature. The words live in the i18n dictionaries under `sortMenu`; a user
// order (`custom:<id>`) is worded by its own label instead.
export interface SortModeButton {
  icon: string;
  // Highlighted whenever an automatic ordering is in effect, i.e. anything but the hand-arranged one.
  active: boolean;
}

/** Every built-in mode, in the order the menu lists them. The user's own orders follow them. */
export const SORT_MODES: readonly BuiltInOrder[] = ["auto", "manual", "priority"];

export const isSortMode = (value: string): value is SortMode => isGridOrderMode(value);

const ICON: Record<BuiltInOrder, string> = {
  auto: "sort",
  manual: "reorder",
  priority: "format_list_numbered",
};
const USER_ORDER_ICON = "tune";

export const isBuiltInSortMode = (mode: SortMode): mode is BuiltInOrder => BUILT_IN_ORDERS.some((order) => order === mode);

export const sortModeIcon = (mode: SortMode): string => (isBuiltInSortMode(mode) ? ICON[mode] : USER_ORDER_ICON);

/** What the menu and the palette offer: the built-in modes, then the user's own orders, then the
 *  current choice when the config no longer has it — so the chosen row is still there to see. */
export function sortModeOptions(orders: readonly GridOrder[], current: SortMode): SortMode[] {
  const offered: SortMode[] = [...SORT_MODES, ...orders.map((order) => customOrderMode(order.id))];
  return offered.includes(current) ? offered : [...offered, current];
}

/** A mode's name: a built-in one in the UI language, a user order by its own label. A stored user
 *  order the config no longer has is named by its id, so the menu still says what is chosen. */
export function sortModeLabel(mode: SortMode, orders: readonly GridOrder[], builtInLabel: (mode: BuiltInOrder) => string): string {
  if (isBuiltInSortMode(mode)) return builtInLabel(mode);
  return customOrderOf(mode, orders)?.label ?? mode.slice(mode.indexOf(":") + 1);
}

export function sortModeButton(mode: SortMode): SortModeButton {
  return { icon: sortModeIcon(mode), active: mode !== "manual" };
}
