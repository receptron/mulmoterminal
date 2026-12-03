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
import { indexBackfill, type IndexRow } from "./indexBackfill.js";
import { indexIn } from "./indexCopy.js";
import { itemsPath } from "./itemWrites.js";
import type { WriteStep } from "./writes.js";

/** One step per collection the app document declares an `index` on — read off the document publish
 *  is writing, because that is what the rules will hold each write to. */
export function indexBackfillWrites(handle: SharedAppHandle, aid: string, appDoc: Record<string, unknown>): WriteStep[] {
  const cids = isRecord(appDoc.collections) ? Object.keys(appDoc.collections) : [];
  return cids.flatMap((cid) => {
    const index = indexIn(appDoc, cid);
    if (index === "absent" || index === "malformed") return [];
    return [
      {
        what: `the index of '${cid}', brought up to date with its rows (${itemsPath(aid, index.collection)})`,
        run: () => backfill(handle, aid, { cid, copy: index.collection, fields: index.fields }),
      },
    ];
  });
}

async function backfill(handle: SharedAppHandle, aid: string, index: { cid: string; copy: string; fields: readonly string[] }): Promise<void> {
  const copiesPath = itemsPath(aid, index.copy);
  const [sources, copies] = await Promise.all([rowsAt(handle, itemsPath(aid, index.cid)), rowsAt(handle, copiesPath)]);
  const plan = indexBackfill(sources, copies, index.fields);
  await Promise.all([...plan.put.map((row) => handle.docs.set(copiesPath, row.id, row.data)), ...plan.drop.map((id) => handle.docs.delete(copiesPath, id))]);
}

async function rowsAt(handle: SharedAppHandle, collectionPath: string): Promise<IndexRow[]> {
  const listed = await handle.docs.list(collectionPath);
  return listed.flatMap((doc) => (isRecord(doc.data) ? [{ id: doc.id, data: doc.data }] : []));
}
