// Shared (firestore-backed) collections — MulmoTerminal is their host.
//
// WHY HERE AND NOT IN MulmoClaude. A shared collection's roster lives in one
// `app.json` per repository, so the unit of sharing is a project directory.
// MulmoClaude is a single managed workspace holding unrelated collections side
// by side, where one `app.json` would put a client list and a set of blood-test
// results under the same roster; it therefore declares no support and unbound
// its accessor (mulmoclaude#2870). MulmoTerminal's roots ARE repositories, so
// the capability is declared here.
//
// TWO SEAMS, NOT ONE. `setSharedCollectionsSupport` answers "does this host
// serve shared collections AT ALL" and is fixed for the process;
// `setFirestoreAccessor` answers "is there a session RIGHT NOW" and comes and
// goes with the remote-host connection. Deriving the first from the second
// would make a schema INVALID whenever nobody is signed in — the acceptance
// gate would refuse it, and the author would be told their collection is
// misconfigured because they happened to be disconnected.
import { setFirestoreAccessor, setSharedCollectionsSupport, type FirestoreDocs } from "@mulmoclaude/core/collection/server";
// The adapter is the one collection module that pulls the firebase SDK in at
// runtime; it ships from its own subpath so the optional peer stays optional.
import { createFirestoreDocs } from "@mulmoclaude/core/collection/firestore";
import type { Firestore } from "firebase/firestore";
import { APPS_COLLECTION, appCountersPath } from "@receptron/sharedapp";
import { currentEmail, currentFirestore, currentUid } from "../remoteHost/session.js";
import { capacityIn, itemsTarget, malformedCapacity } from "../sharedApp/capacity.js";
import { indexedRecord } from "@receptron/sharedapp/view";
import { commitCounted, type CountedCreate } from "../sharedApp/countedCreate.js";
import { indexIn, malformedIndex } from "../sharedApp/indexCopy.js";
import { itemsPath } from "../sharedApp/itemWrites.js";
import { firestoreIndexedCommit, type DocAt, type IndexedCommit } from "../sharedApp/indexedCommit.js";
import { refused } from "../sharedApp/refused.js";

// One adapter per Firestore instance. The accessor runs on every store call and
// the session's Firestore changes on each (re)connect, so cache on identity
// rather than allocating a closure set per read.
let cached: { firestore: Firestore; docs: FirestoreDocs } | null = null;

function docsFor(firestore: Firestore): FirestoreDocs {
  if (cached?.firestore !== firestore) {
    const indexed = indexedDocs(createFirestoreDocs(firestore), firestoreIndexedCommit(firestore));
    cached = { firestore, docs: countedDocs(indexed, (create) => commitCounted(firestore, create)) };
  }
  return cached.docs;
}

/** Core's adapter, with `create` taught the seat counter.
 *
 *  The store creates every record through `docs.create`, and core knows nothing of `capacity`: in a
 *  collection that declares one, the rules refuse any create that does not step
 *  `apps/{aid}/counters/{cid}` in the same commit, so the roster could not add a row at all. The
 *  ceiling is read off the app document — the rules' own source — on each create into an app's
 *  items; every other path, and every uncounted collection, is core's create unchanged. A writer
 *  who may not read the app document asks the counter instead (`createUnseen`). */
export type CommitCounted = (create: CountedCreate) => Promise<"created" | "taken">;

export function countedDocs(base: FirestoreDocs, commit: CommitCounted): FirestoreDocs {
  return { ...base, create: (collectionPath, docId, data) => createCounted(base, commit, collectionPath, docId, data) };
}

async function createCounted(
  base: FirestoreDocs,
  commit: CommitCounted,
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<boolean> {
  const target = itemsTarget(collectionPath);
  if (target === null) return base.create(collectionPath, docId, data);
  const appDoc = await appDocOf(base, target.aid);
  if (appDoc === UNREADABLE) return createUnseen(base, commit, { ...target, itemsPath: collectionPath, id: docId, record: data });
  const capacity = capacityIn(appDoc, target.cid);
  if (capacity === "absent") return base.create(collectionPath, docId, data);
  if (capacity === "malformed") throw new Error(malformedCapacity(target.cid));
  const copy = copyOf(appDoc, target, docId, data);
  const made = await commit({ ...target, itemsPath: collectionPath, id: docId, record: data, capacity, checkHeld: true, ...copy });
  return made === "created";
}

/** The copy a write to `target` carries, for the counted transaction to stage beside the row. */
function copyOf(appDoc: unknown, target: { aid: string; cid: string }, id: string, record: Record<string, unknown>): Pick<CountedCreate, "index"> {
  const index = indexIn(appDoc, target.cid);
  if (index === "absent") return {};
  if (index === "malformed") throw new Error(malformedIndex(target.cid));
  return { index: { itemsPath: itemsPath(target.aid, index.collection), id, record: indexedRecord(record, index.fields) } };
}

/** Core's adapter, with every write into a collection that declares an `index` taught the copy.
 *
 *  The rules hold a create, a replace and a delete there to the copy in the same commit, and core
 *  knows nothing of it: without this the roster could not write a row at all. Asked of the app
 *  document, as `capacity` is; a writer who may not read it writes as core does, and the rules
 *  refuse that write where a copy is declared — the declaration they need is the one this writer
 *  cannot see. */
export function indexedDocs(base: FirestoreDocs, commit: IndexedCommit): FirestoreDocs {
  return {
    ...base,
    create: async (collectionPath, docId, data) => {
      const pair = await pairOf(base, collectionPath, docId);
      if (pair === null) return base.create(collectionPath, docId, data);
      return commit.create(pair.item, data, pair.copy, indexedRecord(data, pair.fields));
    },
    set: async (collectionPath, docId, data) => {
      const pair = await pairOf(base, collectionPath, docId);
      if (pair === null) return base.set(collectionPath, docId, data);
      return commit.set(pair.item, data, pair.copy, indexedRecord(data, pair.fields));
    },
    delete: async (collectionPath, docId) => {
      const pair = await pairOf(base, collectionPath, docId);
      if (pair === null) return base.delete(collectionPath, docId);
      return commit.delete(pair.item, pair.copy);
    },
  };
}

/** The record and its copy, when `collectionPath` is an app's items and that collection declares
 *  one this writer can see; null otherwise. */
async function pairOf(base: FirestoreDocs, collectionPath: string, docId: string): Promise<{ item: DocAt; copy: DocAt; fields: string[] } | null> {
  const target = itemsTarget(collectionPath);
  if (target === null) return null;
  const appDoc = await appDocOf(base, target.aid);
  if (appDoc === UNREADABLE) return null;
  const index = indexIn(appDoc, target.cid);
  if (index === "absent") return null;
  if (index === "malformed") throw new Error(malformedIndex(target.cid));
  return { item: { collectionPath, id: docId }, copy: { collectionPath: itemsPath(target.aid, index.collection), id: docId }, fields: index.fields };
}

/** The ceiling of a collection whose app document this writer may not read. The rules hold the
 *  real one; the host only skips its own "full" check, so a create past it is refused by them. */
const UNKNOWN_CEILING = Number.MAX_SAFE_INTEGER;

/** A create by a writer who cannot read `apps/{aid}` — a role scoped to one collection. Whether the
 *  collection counts is answered by its counter, which anybody may read.
 *
 *  No counter: core's create, as before. A counter: the counted write — and if THAT is refused, a
 *  plain create, because a counter outlives a `capacity` that was taken out of the declaration and
 *  stepping it is then refused. A refused transaction writes nothing, so the second try is safe, and
 *  in a collection that does count the rules refuse it too. */
async function createUnseen(base: FirestoreDocs, commit: CommitCounted, create: Omit<CountedCreate, "capacity" | "checkHeld">): Promise<boolean> {
  const plain = (): Promise<boolean> => base.create(create.itemsPath, create.id, create.record);
  if ((await base.get(appCountersPath(create.aid), create.cid)) === null) return plain();
  try {
    return (await commit({ ...create, capacity: UNKNOWN_CEILING, checkHeld: true })) === "created";
  } catch (err) {
    if (!refused(err)) throw err;
    return plain();
  }
}

/** Says the app document could not be read because the rules refused it. */
const UNREADABLE = Symbol("unreadable");

/** The app document, or `UNREADABLE` when this reader may not see it. Any other failure is
 *  reported as itself. */
async function appDocOf(base: FirestoreDocs, aid: string): Promise<unknown> {
  try {
    return await base.get(APPS_COLLECTION, aid);
  } catch (err) {
    if (refused(err)) return UNREADABLE;
    throw err;
  }
}

export function initSharedCollections(): void {
  setSharedCollectionsSupport(true);
  setFirestoreAccessor(() => {
    const uid = currentUid();
    const email = currentEmail();
    // No session, or a session with no verified address to match the roster
    // against: null, which the store turns into "connect remote-host first"
    // rather than an empty collection.
    if (uid === null || email === null) return null;
    return { docs: docsFor(currentFirestore()), email, uid };
  });
}
