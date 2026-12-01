// Ordering cells by a grid order's keys (common/gridOrder.ts). Pure: the facts a key reads are
// passed in, so every order can be tested without mounting the grid.
import { dirPriority } from "../../common/dirPriorityOrder";
import type { GridOrderKey, GridOrderStatus } from "../../common/gridOrder";
import type { AttentionStatus } from "./attentionStatus";

export interface OrderableCell {
  uid: number;
  cwd: string | null;
  // An empty launch cell has no state to rank, so a `status` key ranks every one of them alike.
  launch: boolean;
}

export interface CellOrderFacts {
  statusByUid: Record<number, AttentionStatus>;
  priorityByCwd: Record<string, number>;
  // When each cell entered its current state; null or absent when not known.
  sinceByUid: Record<number, number | null>;
}

// A state the order does not list ranks after every listed one.
const statusRank = (rank: readonly (readonly GridOrderStatus[])[], status: AttentionStatus): number => {
  const at = rank.findIndex((group) => group.includes(status));
  return at === -1 ? rank.length : at;
};

// Working cells come before every timed one, and keep their manual order among themselves. A
// cell whose time is not known counts as the oldest, still after the working ones.
const OLDEST_FIRST_UNKNOWN = -Number.MAX_VALUE;
const timeValue = (newest: boolean, cell: OrderableCell, facts: CellOrderFacts): number => {
  if (cell.launch) return 0;
  if ((facts.statusByUid[cell.uid] ?? "idle") === "working") return -Infinity;
  const since = facts.sinceByUid[cell.uid] ?? null;
  // Not a finite time is not known either: NaN would tie with everything and break the sort.
  if (since === null || !Number.isFinite(since)) return newest ? Infinity : OLDEST_FIRST_UNKNOWN;
  return newest ? -since : since;
};

const keyValue = (key: GridOrderKey, cell: OrderableCell, facts: CellOrderFacts): number => {
  if (key.by === "priority") return dirPriority(cell.cwd, facts.priorityByCwd);
  if (key.by === "statusChangedAt") return timeValue(key.newest, cell, facts);
  if (cell.launch) return key.rank.length + 1;
  return statusRank(key.rank, facts.statusByUid[cell.uid] ?? "idle");
};

// Compared rather than subtracted, so two unset priorities (both Infinity) tie at 0 instead of NaN.
// Anything that is neither smaller nor larger, NaN included, ties — as the subtraction did.
const compareNumbers = (a: number, b: number): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

/** The first key that tells the two cells apart, or 0 when none does. */
export function compareByKeys(keys: readonly GridOrderKey[], a: OrderableCell, b: OrderableCell, facts: CellOrderFacts): number {
  return keys.reduce((decided, key) => decided || compareNumbers(keyValue(key, a, facts), keyValue(key, b, facts)), 0);
}
