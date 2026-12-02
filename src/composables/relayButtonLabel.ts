// What the cell's own send button says (#3399): the partner it sends to, or how many there are when
// pressing it will ask. Naming the partner is the point — it is what tells a user the two terminals
// can hand turns to each other at all.
import { cellNumberLabel } from "./cellSlotNumbers";
import type { SlotInfo } from "./readableSlot";

export type RelayButtonLabel = { kind: "one"; name: string } | { kind: "many"; count: number };

/** `codex #4` for a grid cell, the agent alone for a slot outside the grid. */
export const partnerShortName = (slot: SlotInfo): string => {
  const number = cellNumberLabel(slot.key);
  return number === null ? slot.agent : `${slot.agent} ${number}`;
};

/** Null when there is no partner, which is when the button is not shown. */
export function relayButtonLabel(partners: readonly SlotInfo[]): RelayButtonLabel | null {
  const [only] = partners;
  if (only === undefined) return null;
  return partners.length === 1 ? { kind: "one", name: partnerShortName(only) } : { kind: "many", count: partners.length };
}
