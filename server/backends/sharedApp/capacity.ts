// How many rows a `capacity` collection may still take — the decisions, with no database in them.
//
// The deployed rules hold every create in such a collection to one step of `apps/{aid}/counters/{cid}`
// (`{ count, last }`): `+1`, never past the ceiling, naming the new row, in the same commit. A
// missing counter refuses every create, and only the owner may lower one. This module answers the
// three questions a writer asks first — is this collection counted, is there a seat, which path is
// this — so the transaction in `countedCreate.ts` holds nothing but the SDK calls.
import { isRecord } from "../../../common/isRecord.js";

/** No seat left. Named so every caller reports it as itself rather than as a rules refusal. */
export const CAPACITY_FULL = "capacity-full";

/** The counter is absent or holds something that is not a count. The rules refuse every create
 *  then, and the fix is the owner's: publish again (it creates a missing counter) or reset it. */
export const NO_COUNTER = "no-seat-counter";

/** The ceiling the rules hold `cid` to, read off the app document — their own source.
 *
 *  `"absent"` is an uncounted collection. `"malformed"` is a declared ceiling the rules cannot use:
 *  `capacity is int` fails, so every create is refused, and writing anyway would only collect that. */
export function capacityIn(appDoc: unknown, cid: string): number | "absent" | "malformed" {
  if (!isRecord(appDoc) || !isRecord(appDoc.collections)) return "absent";
  const config = Object.hasOwn(appDoc.collections, cid) ? appDoc.collections[cid] : undefined;
  if (!isRecord(config) || !Object.hasOwn(config, "capacity")) return "absent";
  return isCount(config.capacity) && config.capacity > 0 ? config.capacity : "malformed";
}

/** The counter after this create, or why there is no seat for it. */
export function nextSeat(counter: unknown, capacity: number, itemId: string): { count: number; last: string } | typeof CAPACITY_FULL | typeof NO_COUNTER {
  if (!isRecord(counter) || !isCount(counter.count)) return NO_COUNTER;
  if (counter.count >= capacity) return CAPACITY_FULL;
  return { count: counter.count + 1, last: itemId };
}

/** The app and collection a store path writes records into, or null for any other path. */
export function itemsTarget(collectionPath: string): { aid: string; cid: string } | null {
  const parts = collectionPath.split("/");
  if (parts.length !== 5 || parts[0] !== "apps" || parts[2] !== "collections" || parts[4] !== "items") return null;
  const [, aid, , cid] = parts;
  if (aid === undefined || cid === undefined || aid === "" || cid === "") return null;
  return { aid, cid };
}

/** What `capacityIn`'s `"malformed"` means, said to whoever was about to write. */
export const malformedCapacity = (cid: string): string =>
  `'${cid}' declares a capacity that is not a positive whole number, so the rules refuse every new row. Fix collections.${cid}.capacity in app.json and publish again.`;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
