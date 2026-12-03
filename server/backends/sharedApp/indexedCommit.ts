// A write to a collection that declares an `index`, and the write to its copy, as ONE commit.
//
// The rules read the copy with `getAfter()` on every source write (`indexOk` / `indexGone`) and
// accept a copy write only beside its source's change (`indexPut` / `indexDrop`), so neither half
// can be sent alone. A create and a delete are TRANSACTIONS for the reason core's own are: the
// answer "was it there?" has to be read inside the commit that acts on it.
import { doc, runTransaction, writeBatch, type Firestore } from "firebase/firestore";

/** One document: the collection path it lives under and its id. */
export interface DocAt {
  collectionPath: string;
  id: string;
}

export interface IndexedCommit {
  /** Create the record and its copy. False when the record's id is already held. */
  create: (item: DocAt, record: Record<string, unknown>, copy: DocAt, copyRecord: Record<string, unknown>) => Promise<boolean>;
  /** Create or replace the record, and replace the copy to match. */
  set: (item: DocAt, record: Record<string, unknown>, copy: DocAt, copyRecord: Record<string, unknown>) => Promise<void>;
  /** Delete the record and its copy. False when the record did not exist. */
  delete: (item: DocAt, copy: DocAt) => Promise<boolean>;
}

export function firestoreIndexedCommit(db: Firestore): IndexedCommit {
  const ref = (at: DocAt) => doc(db, at.collectionPath, at.id);
  return {
    create: (item, record, copy, copyRecord) =>
      runTransaction(db, async (tx) => {
        if ((await tx.get(ref(item))).exists()) return false;
        tx.set(ref(item), record);
        tx.set(ref(copy), copyRecord);
        return true;
      }),
    set: async (item, record, copy, copyRecord) => {
      const batch = writeBatch(db);
      batch.set(ref(item), record);
      batch.set(ref(copy), copyRecord);
      await batch.commit();
    },
    delete: (item, copy) =>
      runTransaction(db, async (tx) => {
        if (!(await tx.get(ref(item))).exists()) return false;
        tx.delete(ref(item));
        tx.delete(ref(copy));
        return true;
      }),
  };
}
