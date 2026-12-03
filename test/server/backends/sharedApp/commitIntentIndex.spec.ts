// @vitest-environment node
//
// An intent against a collection that declares an `index` carries the copy's half, judged by the
// package (`JudgedIntent.index`). The rules read the copy with `getAfter()`, so that half must be in
// the SAME batch as the record's — these pin the batch, not the calls.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JudgedIntent } from "@receptron/sharedapp/view";

const committed: string[] = [];

vi.mock("firebase/firestore", () => {
  class FieldPath {
    constructor(readonly name: string) {}
  }
  return {
    FieldPath,
    collection: (_db: unknown, collectionPath: string) => ({ collectionPath }),
    doc: (parent: { collectionPath: string }, docId: string) => ({ path: `${parent.collectionPath}/${docId}` }),
    writeBatch: () => {
      const ops: string[] = [];
      return {
        set: (ref: { path: string }, data: unknown) => ops.push(`set ${ref.path} ${JSON.stringify(data)}`),
        delete: (ref: { path: string }) => ops.push(`delete ${ref.path}`),
        // The variadic `(field, value, ...more)` form, read back as one object per update.
        update: (ref: { path: string }, ...pairs: unknown[]) => {
          const fields: Record<string, unknown> = {};
          for (let at = 0; at < pairs.length; at += 2) {
            const field = pairs[at];
            fields[field instanceof FieldPath ? field.name : String(field)] = pairs[at + 1];
          }
          ops.push(`update ${ref.path} ${JSON.stringify(fields)}`);
        },
        commit: () => {
          committed.push(...ops);
          return Promise.resolve();
        },
      };
    },
  };
});
vi.mock("../../../../server/backends/remoteHost/session.js", () => ({ currentFirestore: () => ({}) }));

const { commitIntent } = await import("../../../../server/backends/sharedApp/itemWrites.js");

const ITEMS = "apps/a1/collections/articles/items";
const COPIES = "apps/a1/collections/article-index/items";
const intent = (over: Partial<JudgedIntent>): JudgedIntent => ({ requestId: "r1", kind: "correct", cid: "articles", itemId: "s", ...over });

describe("commitIntent with an index", () => {
  beforeEach(() => {
    committed.length = 0;
  });

  it("updates the copy's moved fields in the same batch as the correction", async () => {
    expect(await commitIntent("a1", intent({ values: { title: "T2", body: "# new" }, index: { cid: "article-index", values: { title: "T2" } } }))).toBeNull();
    expect(committed).toEqual([`update ${COPIES}/s {"title":"T2"}`, `update ${ITEMS}/s {"title":"T2","body":"# new"}`]);
  });

  it("takes the copy with a withdrawal", async () => {
    expect(await commitIntent("a1", intent({ kind: "withdraw", index: { cid: "article-index", remove: true } }))).toBeNull();
    expect(committed).toEqual([`delete ${COPIES}/s`, `delete ${ITEMS}/s`]);
  });

  it("moves a status the copy carries beside the record's own move", async () => {
    expect(
      await commitIntent(
        "a1",
        intent({ kind: "transition", field: "status", to: "retracted", index: { cid: "article-index", values: { status: "retracted" } } }),
      ),
    ).toBeNull();
    expect(committed).toEqual([`update ${COPIES}/s {"status":"retracted"}`, `update ${ITEMS}/s {"status":"retracted"}`]);
  });

  it("writes no copy where the package planned none", async () => {
    expect(await commitIntent("a1", intent({ values: { body: "# new" } }))).toBeNull();
    expect(committed).toEqual([`update ${ITEMS}/s {"body":"# new"}`]);
  });
});
