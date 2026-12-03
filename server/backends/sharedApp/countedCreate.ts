// One create in a `capacity` collection: the row, its mirror if any, and the seat, in one commit.
//
// A TRANSACTION, because the rules judge the step against the counter as it stood: two writers who
// read the same count send the same step, the rules accept one, and the SDK re-runs the other
// against the new count — which is the only thing that keeps the ceiling a ceiling.
//
// `checkHeld` is the reader's question, asked inside the transaction so a concurrent claim re-runs
// it. A submitter who cannot read the collection must not ask it — the get is refused before
// anything is written — and the rules' `!exists(row)` on the counter step covers that case instead.
import { doc, runTransaction, type Firestore } from "firebase/firestore";
import { appCountersPath } from "@receptron/sharedapp";
import { CAPACITY_FULL, NO_COUNTER, nextSeat } from "./capacity.js";

export interface CountedCreate {
  aid: string;
  cid: string;
  /** `apps/{aid}/collections/{cid}/items` — passed in so this module owns no path but the counter's. */
  itemsPath: string;
  id: string;
  record: Record<string, unknown>;
  capacity: number;
  checkHeld: boolean;
  mirror?: { itemsPath: string; id: string; state: string };
  /** The collection's copy (`collections[cid].index`), written in the same transaction: the rules
   *  refuse the row without it. */
  index?: { itemsPath: string; id: string; record: Record<string, unknown> };
}

/** Aborts the transaction when the id is held; never escapes this module. */
class Held extends Error {}

/** `"taken"` when a reader finds the id already there. Throws `CAPACITY_FULL` or `NO_COUNTER` as an
 *  Error's message, or the SDK's own error. */
export async function commitCounted(db: Firestore, create: CountedCreate): Promise<"created" | "taken"> {
  const { aid, cid, id, record, capacity, checkHeld, mirror, index } = create;
  const item = doc(db, create.itemsPath, id);
  const counter = doc(db, appCountersPath(aid), cid);
  try {
    await runTransaction(db, async (tx) => {
      if (checkHeld && (await tx.get(item)).exists()) throw new Held();
      const held = await tx.get(counter);
      const seat = nextSeat(held.exists() ? held.data() : null, capacity, id);
      if (seat === CAPACITY_FULL || seat === NO_COUNTER) throw new Error(seat);
      tx.set(item, record);
      if (mirror !== undefined) tx.update(doc(db, mirror.itemsPath, mirror.id), { state: mirror.state });
      if (index !== undefined) tx.set(doc(db, index.itemsPath, index.id), index.record);
      tx.update(counter, seat);
    });
    return "created";
  } catch (err) {
    if (err instanceof Held) return "taken";
    throw err;
  }
}
