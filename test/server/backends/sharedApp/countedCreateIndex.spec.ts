// @vitest-environment node
//
// A create in a `capacity` collection that also declares an `index`: the row, the copy and the seat
// in ONE transaction. The rules refuse the row without the seat step and without the copy, so a
// copy written in a second commit would never be reached.
import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";

const committed: string[] = [];

vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, collectionPath: string, docId: string) => ({ path: `${collectionPath}/${docId}` }),
  runTransaction: async (_db: unknown, body: (tx: unknown) => Promise<void>) => {
    const ops: string[] = [];
    await body({
      get: (ref: { path: string }) => {
        const counter = ref.path.includes("/counters/");
        return Promise.resolve({ exists: () => counter, data: () => ({ count: 1, last: "earlier" }) });
      },
      set: (ref: { path: string }, data: unknown) => ops.push(`set ${ref.path} ${JSON.stringify(data)}`),
      update: (ref: { path: string }, data: unknown) => ops.push(`update ${ref.path} ${JSON.stringify(data)}`),
    });
    committed.push(...ops);
  },
}));

const { commitCounted } = await import("../../../../server/backends/sharedApp/countedCreate.js");

/** Never read: every SDK call that would take it is mocked above. */
const db: Firestore = Object.create(null);

describe("commitCounted with an index", () => {
  it("stages the row, the copy and the seat step in one transaction", async () => {
    const made = await commitCounted(db, {
      aid: "a1",
      cid: "articles",
      itemsPath: "apps/a1/collections/articles/items",
      id: "s",
      record: { title: "T", body: "# body" },
      capacity: 3,
      checkHeld: true,
      index: { itemsPath: "apps/a1/collections/article-index/items", id: "s", record: { title: "T" } },
    });
    expect(made).toBe("created");
    expect(committed).toEqual([
      'set apps/a1/collections/articles/items/s {"title":"T","body":"# body"}',
      'set apps/a1/collections/article-index/items/s {"title":"T"}',
      'update apps/a1/counters/articles {"count":2,"last":"s"}',
    ]);
  });
});
