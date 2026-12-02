// What the `mark-unread` key does (#2335): the roster row menu's unread / read toggle (#2299),
// aimed at the enlarged cell, or at the one holding the cursor when nothing is enlarged.
import type { AttentionStatus } from "./attentionStatus";
import { attentionAction } from "./rowMenu";
import { slotKeyOfUid } from "./cellSlotKey";
import type { Cell } from "./gridTabs";

export interface MarkableRow {
  uid: number;
  status: AttentionStatus;
  markable: boolean;
}

export interface MarkUnreadTarget {
  uid: number;
  /** true marks it unread (waiting), false marks it read. */
  waiting: boolean;
}

/** The cell to mark and which way, or null when the key has nothing to act on. `connected` is
 *  asked because the mark travels down the cell's socket — a closed one would drop it silently. */
export function markUnreadTarget(
  rows: readonly MarkableRow[],
  expandedUid: number | null,
  focusedUid: number | null,
  connected: (uid: number) => boolean,
): MarkUnreadTarget | null {
  const uid = expandedUid ?? focusedUid;
  const row = uid === null ? undefined : rows.find((r) => r.uid === uid);
  if (!row) return null;
  const action = attentionAction(row.status, row.markable && connected(row.uid));
  return action === null ? null : { uid: row.uid, waiting: action === "unread" };
}

/** The same aim, as the slot the mark goes down: a cell is marked on its own socket, which has to be
 *  open, and a row whose cell the grid no longer holds is not marked at all. */
export function markUnreadSlot(
  cells: readonly Pick<Cell, "uid" | "id">[],
  rows: readonly MarkableRow[],
  expandedUid: number | null,
  focusedUid: number | null,
  slotConnected: (slot: string) => boolean,
): { slot: string; waiting: boolean } | null {
  const connected = (uid: number): boolean => {
    const slot = slotKeyOfUid(cells, uid);
    return slot !== null && slotConnected(slot);
  };
  const target = markUnreadTarget(rows, expandedUid, focusedUid, connected);
  const slot = target ? slotKeyOfUid(cells, target.uid) : null;
  return target && slot !== null ? { slot, waiting: target.waiting } : null;
}
