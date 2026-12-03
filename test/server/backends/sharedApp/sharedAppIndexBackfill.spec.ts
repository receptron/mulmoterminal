// @vitest-environment node
//
// Publish brings every declared `index` up to date with the rows already there: the copies a row
// that predates the index is missing, the copies holding fields the declaration no longer lists,
// and the orphans — written only after the app document pairs each copy with its source.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setFirestoreAccessor, setSharedCollectionsSupport, type FirestoreDocs, type FirestoreDoc } from "@mulmoclaude/core/collection/server";
import { initCollectionsBackend } from "../../../../server/backends/collections/collections.js";
import { publishSharedApp } from "../../../../server/backends/sharedApp/publish.js";
import { makeTempDir } from "../../../support/tempDir";
import { fakeServerTimestamp } from "../../../support/serverTimestamp.js";

const AID = "app-under-test";
const OWNER = { uid: "uid-owner", email: "owner@example.com" };

/** An in-memory `FirestoreDocs` that REMEMBERS THE ORDER of writes. The order is the assertion in
 *  half this file, and a store that only kept final state would pass every one of these tests
 *  while the app opened before it had anything to show. */
class FakeDocs implements FirestoreDocs {
  timestamp = fakeServerTimestamp;
  readonly store = new Map<string, Map<string, Record<string, unknown>>>();
  readonly writes: string[] = [];
  /** Path/id whose next write throws — how a half-finished run is produced. */
  failAt: string | null = null;
  /** Model the rules' actual shape: a shared collection's records are authorized through
   *  `apps/{aid}`, so while that document is missing, reading them is denied rather than empty. */
  readsDeniedUntilApp = false;
  /** Collection path whose listing throws — a transient failure, as opposed to a refusal. */
  failListing: string | null = null;
  /** Refuse the app-document read even though it exists — somebody else's app. */
  readsDeniedForApp = false;
  /** The `code` a refused read carries. `failed-precondition` is a FAULT, not a refusal, and the
   *  caller has to tell them apart. */
  readErrorCode = "permission-denied";

  private bucket(collectionPath: string): Map<string, Record<string, unknown>> {
    const existing = this.store.get(collectionPath);
    if (existing) return existing;
    const created = new Map<string, Record<string, unknown>>();
    this.store.set(collectionPath, created);
    return created;
  }

  list = (collectionPath: string): Promise<FirestoreDoc[]> => {
    if (this.failListing === collectionPath) {
      return Promise.reject(new Error("unavailable (test)"));
    }
    // The rules again: a record listing is authorized through the app document, so while that is
    // missing the listing is REFUSED rather than empty.
    if (this.readsDeniedUntilApp && !this.app() && collectionPath.includes("/collections/")) {
      return Promise.reject(Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }));
    }
    const docs = [...this.bucket(collectionPath)].sort(([left], [right]) => (left < right ? -1 : 1));
    return Promise.resolve(docs.map(([id, data]) => ({ id, data })));
  };

  get = (collectionPath: string, docId: string): Promise<unknown | null> => {
    // The rules' actual shape: `apps/{aid}`'s read resolves the roster out of the document, so a
    // document that does not exist makes the expression fail and the read is REFUSED — the same
    // answer as somebody else's app. A fake that answered `null` would let a first deploy pass a
    // test the real thing cannot pass.
    const existing = this.bucket(collectionPath).get(docId);
    if (collectionPath === "apps" && (!existing || this.readsDeniedForApp || this.readErrorCode !== "permission-denied")) {
      return Promise.reject(Object.assign(new Error("read refused (test)"), { code: this.readErrorCode }));
    }
    return Promise.resolve(existing ?? null);
  };

  set = (collectionPath: string, docId: string, data: Record<string, unknown>): Promise<void> => {
    const key = `${collectionPath}/${docId}`;
    if (this.failAt === key) return Promise.reject(new Error("permission-denied (test)"));
    // The one rule this fake models, because a caller DEPENDS on being refused: `appSlugs`'
    // update rule pins `aid`, so a write naming a different app is rejected. That refusal is how
    // the reservation code asks "is this name ours?" about a document it may not read.
    const existing = this.bucket(collectionPath).get(docId);
    if (collectionPath === "appSlugs" && existing && existing.aid !== data.aid) {
      // Rejected the way the SDK rejects: the `code` is what separates "the rules said no" from
      // "the question never got an answer", and the caller reads exactly that difference.
      return Promise.reject(Object.assign(new Error("appSlugs.aid is immutable (test)"), { code: "permission-denied" }));
    }
    this.writes.push(`set ${key}`);
    this.bucket(collectionPath).set(docId, structuredClone(data));
    return Promise.resolve();
  };

  create = (collectionPath: string, docId: string, data: Record<string, unknown>): Promise<boolean> => {
    // create-if-absent is a TRANSACTION, and it begins by reading the document. For the two
    // collections whose read rule resolves out of a document that does not exist yet
    // (`apps/{aid}`, `appSlugs/{slug}`), that read is refused — so `create` can never claim a
    // fresh id there, however atomic it looks. Modelled here because the code got it wrong once
    // and nothing in a fake that answered `false` would have said so.
    if (!this.bucket(collectionPath).has(docId) && (collectionPath === "apps" || collectionPath === "appSlugs")) {
      return Promise.reject(Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }));
    }
    if (this.bucket(collectionPath).has(docId)) return Promise.resolve(false);
    this.writes.push(`create ${collectionPath}/${docId}`);
    this.bucket(collectionPath).set(docId, structuredClone(data));
    return Promise.resolve(true);
  };

  delete = (collectionPath: string, docId: string): Promise<boolean> => {
    this.writes.push(`delete ${collectionPath}/${docId}`);
    return Promise.resolve(this.bucket(collectionPath).delete(docId));
  };

  watch = (): (() => void) => () => {};

  app = (): Record<string, unknown> | undefined => this.store.get("apps")?.get(AID);
  doc = (collectionPath: string, docId: string): Record<string, unknown> | undefined => this.store.get(collectionPath)?.get(docId);
}

let docs = new FakeDocs();
let root = "";

const schemaFor = (slug: string) => ({
  title: slug,
  icon: "star",
  primaryKey: "id",
  storage: { type: "firestore" },
  fields: { id: { type: "string", label: "ID", primary: true, required: true }, note: { type: "string", label: "Note" } },
});

function writeCollection(dir: string, slug: string): void {
  mkdirSync(path.join(dir, ".claude", "skills", slug), { recursive: true });
  writeFileSync(path.join(dir, ".claude", "skills", slug, "schema.json"), JSON.stringify(schemaFor(slug)));
}

function writeApp(dir: string, app: Record<string, unknown>): void {
  writeFileSync(path.join(dir, "app.json"), JSON.stringify(app));
}

const declaration = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  aid: AID,
  name: "App Under Test",
  members: { [OWNER.email]: { "*": "owner" } },
  ...extra,
});

const stamp = { now: () => 1_700_000_000_000, resolveCommit: () => Promise.resolve({ commit: "c0ffee", dirty: false }) };

describe("publish: an index over rows that predate it", () => {
  beforeAll(() => {
    initCollectionsBackend({ workspace: makeTempDir("mt-index-backfill-ws-") });
    setSharedCollectionsSupport(true);
    setFirestoreAccessor(() => ({ docs, email: OWNER.email, uid: OWNER.uid }));
  });

  const ITEMS = `apps/${AID}/collections/bookings/items`;
  const COPIES = `apps/${AID}/collections/booking-index/items`;
  const indexed = () =>
    declaration({ collections: { bookings: { index: { collection: "booking-index", fields: ["note"] } }, "booking-index": { indexOf: "bookings" } } });

  beforeEach(() => {
    docs = new FakeDocs();
    root = makeTempDir("mt-index-backfill-");
    writeCollection(root, "bookings");
    writeCollection(root, "booking-index");
    writeApp(root, indexed());
  });

  it("refuses, before writing anything, a copy schema that requires a field the index does not copy", async () => {
    const schema = { ...schemaFor("booking-index"), fields: { ...schemaFor("booking-index").fields, note: { type: "string", label: "Note", required: true } } };
    writeFileSync(path.join(root, ".claude", "skills", "booking-index", "schema.json"), JSON.stringify(schema));
    writeApp(
      root,
      declaration({ collections: { bookings: { index: { collection: "booking-index", fields: ["id"] } }, "booking-index": { indexOf: "bookings" } } }),
    );

    const result = await publishSharedApp(root, stamp);

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.problems.join("\n")).toContain("requires 'note'");
    expect(docs.writes).toEqual([]);
  });

  it("writes each row's copy and drops the orphan, after the app document pairs them", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    docs.store.set(COPIES, new Map([["ghost", { note: "gone" }]]));

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false ? result.problems : []).toEqual([]);
    expect(docs.doc(COPIES, "a")).toEqual({ note: "first" });
    expect(docs.doc(COPIES, "ghost")).toBeUndefined();
    // The rules refuse a copy written alone until the app document pairs it with its source.
    const appWrite = docs.writes.lastIndexOf(`set apps/${AID}`);
    const firstPairing = docs.writes.indexOf(`set apps/${AID}`);
    expect(docs.writes.indexOf(`set ${COPIES}/a`)).toBeGreaterThan(firstPairing);
    expect(docs.writes.indexOf(`delete ${COPIES}/ghost`)).toBeGreaterThan(firstPairing);
    expect(appWrite).toBeGreaterThanOrEqual(firstPairing);
  });

  it("writes no copy on a publish that changes nothing", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    docs.writes.length = 0;

    const again = await publishSharedApp(root, stamp);

    expect(again.ok === false ? again.problems : []).toEqual([]);
    expect(docs.writes.filter((write) => write.includes("/booking-index/items/"))).toEqual([]);
  });

  it("rewrites every copy when the declared fields change", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    writeApp(
      root,
      declaration({
        collections: { bookings: { index: { collection: "booking-index", fields: ["id", "note"] } }, "booking-index": { indexOf: "bookings" } },
      }),
    );

    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    expect(docs.doc(COPIES, "a")).toEqual({ id: "a", note: "first" });
  });

  it("names the step, and says the app is live, when a copy write fails", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    docs.failAt = `${COPIES}/a`;

    const result = await publishSharedApp(root, stamp);

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.partial).toBe(true);
    expect(result.ok === false && result.problems.join("\n")).toContain("the index of 'bookings'");
  });

  it("empties the copy an index taken out of the declaration leaves behind", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    expect(docs.doc(COPIES, "a")).toBeDefined();
    writeApp(root, declaration({ collections: { bookings: {}, "booking-index": {} } }));

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false ? result.problems : []).toEqual([]);
    expect(docs.doc(COPIES, "a")).toBeUndefined();
    expect(docs.doc(ITEMS, "a")).toBeDefined();
    // Only once the app document no longer pairs them: until then the rules refuse the delete.
    expect(docs.writes.indexOf(`delete ${COPIES}/a`)).toBeGreaterThan(docs.writes.lastIndexOf(`set apps/${AID}`));
  });

  it("moves the copies when the index is pointed at another collection", async () => {
    writeCollection(root, "headlines");
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    writeApp(
      root,
      declaration({
        collections: { bookings: { index: { collection: "headlines", fields: ["note"] } }, headlines: { indexOf: "bookings" }, "booking-index": {} },
      }),
    );

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false ? result.problems : []).toEqual([]);
    expect(docs.doc(`apps/${AID}/collections/headlines/items`, "a")).toEqual({ note: "first" });
    expect(docs.doc(COPIES, "a")).toBeUndefined();
  });

  it("keeps the rows of a copy the next declaration makes a source, and copies them on", async () => {
    writeCollection(root, "headlines");
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    writeApp(
      root,
      declaration({
        collections: { bookings: {}, "booking-index": { index: { collection: "headlines", fields: ["note"] } }, headlines: { indexOf: "booking-index" } },
      }),
    );

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false ? result.problems : []).toEqual([]);
    expect(docs.doc(COPIES, "a")).toEqual({ note: "first" });
    expect(docs.doc(`apps/${AID}/collections/headlines/items`, "a")).toEqual({ note: "first" });
  });

  it("empties a retired copy in one publish when its next declaration leaves the delete alone", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    writeApp(root, declaration({ collections: { bookings: {}, "booking-index": { publishField: "published" } } }));

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false ? result.problems : []).toEqual([]);
    expect(docs.doc(COPIES, "a")).toBeUndefined();
  });

  it("refuses, before writing anything, to retire a copy the next declaration makes immutable", async () => {
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    writeApp(root, declaration({ collections: { bookings: {}, "booking-index": { immutable: true } } }));
    docs.writes.length = 0;

    const result = await publishSharedApp(root, stamp);

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.partial).toBe(false);
    expect(result.ok === false && result.problems.join("\n")).toContain("collections.booking-index was an index");
    expect(docs.writes).toEqual([]);
    expect(docs.doc(COPIES, "a")).toBeDefined();
  });

  it("waits out every copy write before saying how many landed", async () => {
    docs.store.set(
      ITEMS,
      new Map([
        ["a", { id: "a", note: "first" }],
        ["b", { id: "b", note: "second" }],
      ]),
    );
    docs.failAt = `${COPIES}/a`;

    const result = await publishSharedApp(root, stamp);

    expect(result.ok === false && result.problems.join("\n")).toContain("1 of 2 writes were refused");
    expect(docs.doc(COPIES, "b")).toEqual({ note: "second" });
  });

  it("writes nothing into a copy when no collection declares one", async () => {
    writeApp(root, declaration());
    docs.store.set(ITEMS, new Map([["a", { id: "a", note: "first" }]]));
    expect((await publishSharedApp(root, stamp)).ok).toBe(true);
    expect(docs.writes.filter((write) => write.includes("/items/"))).toEqual([]);
  });
});
