// Publish's step that brings every declared `index` up to date with the rows already there.
//
// AFTER THE APP DOCUMENT, and it cannot be anywhere else. The rules accept a copy written on its
// own only when the app document already pairs it with its source (`indexPaired`), so a backfill
// before that write is refused outright. The cost is a window: between the app document landing
// and this step finishing, a row that has no copy yet cannot be updated or deleted by anybody. A run
// that stops inside it leaves exactly that, and publishing again finishes the job — the plan is
// recomputed from what is there, so a second run writes only what the first did not.
import { isRecord } from "../../../common/isRecord.js";
import type { SharedAppHandle } from "./context.js";
import { indexBackfill, retiredCopies, type IndexRow } from "./indexBackfill.js";
import { indexIn } from "./indexCopy.js";
import { itemsPath } from "./itemWrites.js";
import type { WriteStep } from "./writes.js";

/** One step per collection the app document declares an `index` on — read off the document publish
 *  is writing, because that is what the rules will hold each write to — and one per copy collection
 *  the live document paired and this one no longer does, emptied. */
export function indexBackfillWrites(handle: SharedAppHandle, aid: string, appDoc: Record<string, unknown>, live: unknown): WriteStep[] {
  const cids = isRecord(appDoc.collections) ? Object.keys(appDoc.collections) : [];
  const backfills = cids.flatMap((cid) => {
    const index = indexIn(appDoc, cid);
    if (index === "absent" || index === "malformed") return [];
    return [
      {
        what: `the index of '${cid}', brought up to date with its rows (${itemsPath(aid, index.collection)})`,
        run: () => backfill(handle, aid, { cid, copy: index.collection, fields: index.fields }),
      },
    ];
  });
  // After this publish's app document, which no longer pairs them: the rules let an index row go
  // only with its source while it is paired (`indexDrop`), and as an ordinary row once it is not.
  const retirements = retiredCopies(live, appDoc).map((copy) => ({
    what: `the rows of '${copy}', no longer the index of anything (${itemsPath(aid, copy)})`,
    run: () => retire(handle, itemsPath(aid, copy)),
  }));
  return [...backfills, ...retirements];
}

async function backfill(handle: SharedAppHandle, aid: string, index: { cid: string; copy: string; fields: readonly string[] }): Promise<void> {
  const copiesPath = itemsPath(aid, index.copy);
  const [sources, copies] = await Promise.all([rowsAt(handle, itemsPath(aid, index.cid)), rowsAt(handle, copiesPath)]);
  const plan = indexBackfill(sources, copies, index.fields);
  await settleAll([
    ...plan.put.map((row) => () => handle.docs.set(copiesPath, row.id, row.data)),
    ...plan.drop.map((id) => () => deleted(handle, copiesPath, id)),
  ]);
}

async function retire(handle: SharedAppHandle, copiesPath: string): Promise<void> {
  const copies = await handle.docs.list(copiesPath);
  await settleAll(copies.map((copy) => () => deleted(handle, copiesPath, copy.id)));
}

const deleted = async (handle: SharedAppHandle, collectionPath: string, id: string): Promise<void> => {
  await handle.docs.delete(collectionPath, id);
};

/** Every write, waited out before anything is said: failing at the first refusal would report the
 *  step as not written while its siblings went on landing. */
async function settleAll(writes: readonly (() => Promise<void>)[]): Promise<void> {
  const settled = await Promise.allSettled(writes.map((write) => write()));
  const refused = settled.filter((result): result is PromiseRejectedResult => result.status === "rejected").map((result): unknown => result.reason);
  if (refused.length === 0) return;
  const first = refused[0];
  const reason = first instanceof Error ? first.message : String(first);
  throw new Error(`${refused.length} of ${writes.length} writes were refused (the first: ${reason}); the other ${writes.length - refused.length} landed`);
}

/** A row's data, or a stop: a document that is not a map cannot be copied, and reading it as absent
 *  would take its copy for an orphan and delete it. */
async function rowsAt(handle: SharedAppHandle, collectionPath: string): Promise<IndexRow[]> {
  const listed = await handle.docs.list(collectionPath);
  return listed.map((doc) => {
    if (!isRecord(doc.data)) throw new Error(`${collectionPath}/${doc.id} is not a document this publish can read as a record`);
    return { id: doc.id, data: doc.data };
  });
}
