// @vitest-environment node
//
// What publish writes into an `index` so the rows already there carry the copy the rules require.
// Each "writes" case is paired with the "leaves alone" case one change away: a function that put
// every row would pass every assertion about putting.
import { describe, expect, it } from "vitest";
import type { FirestoreDocs } from "@mulmoclaude/core/collection/server";
import { indexBackfillWrites } from "../../../../server/backends/sharedApp/indexBackfillWrites.js";
import { indexBackfill, retiredCopies, retirementProblems, sameValue } from "../../../../server/backends/sharedApp/indexBackfill.js";

const FIELDS = ["title", "publishedAt"];
const row = (id: string, data: Record<string, unknown>) => ({ id, data });

describe("indexBackfill", () => {
  it("writes the copy a row that predates the index does not have", () => {
    expect(indexBackfill([row("a", { title: "T", body: "# b", publishedAt: 1 })], [], FIELDS)).toEqual({
      put: [row("a", { title: "T", publishedAt: 1 })],
      drop: [],
    });
  });

  it("leaves a copy that already matches, so a publish that changes nothing writes nothing", () => {
    const sources = [row("a", { title: "T", body: "# b", publishedAt: 1 })];
    expect(indexBackfill(sources, [row("a", { publishedAt: 1, title: "T" })], FIELDS)).toEqual({ put: [], drop: [] });
  });

  it("rewrites a copy whose value drifted, or that holds a field the declaration no longer lists", () => {
    const sources = [row("a", { title: "T2", publishedAt: 1 }), row("b", { title: "U", publishedAt: 2 })];
    const copies = [row("a", { title: "T", publishedAt: 1 }), row("b", { title: "U", publishedAt: 2, lede: "old" })];
    expect(indexBackfill(sources, copies, FIELDS).put).toEqual([row("a", { title: "T2", publishedAt: 1 }), row("b", { title: "U", publishedAt: 2 })]);
  });

  it("rewrites a copy missing a field the source carries, and keeps a field absent from both absent", () => {
    expect(indexBackfill([row("a", { title: "T", publishedAt: 1 })], [row("a", { title: "T" })], FIELDS).put).toEqual([
      row("a", { title: "T", publishedAt: 1 }),
    ]);
    expect(indexBackfill([row("a", { title: "T" })], [row("a", { title: "T" })], FIELDS).put).toEqual([]);
  });

  it("drops a copy whose source row is gone, and only that one", () => {
    const sources = [row("a", { title: "T" })];
    expect(indexBackfill(sources, [row("a", { title: "T" }), row("ghost", { title: "G" })], FIELDS).drop).toEqual(["ghost"]);
    expect(indexBackfill(sources, [row("a", { title: "T" })], FIELDS).drop).toEqual([]);
  });

  it("compares structured values by value, not by identity", () => {
    const stamp = { seconds: 1, nanoseconds: 0 };
    expect(indexBackfill([row("a", { publishedAt: stamp })], [row("a", { publishedAt: { seconds: 1, nanoseconds: 0 } })], FIELDS).put).toEqual([]);
    expect(indexBackfill([row("a", { publishedAt: stamp })], [row("a", { publishedAt: { seconds: 2, nanoseconds: 0 } })], FIELDS).put).toHaveLength(1);
  });

  it("repairs a copy holding null where the source holds NaN, which JSON would call the same", () => {
    expect(indexBackfill([row("a", { publishedAt: Number.NaN })], [row("a", { publishedAt: null })], FIELDS).put).toHaveLength(1);
    expect(indexBackfill([row("a", { publishedAt: Number.NaN })], [row("a", { publishedAt: Number.NaN })], FIELDS).put).toEqual([]);
  });

  it("writes nothing for an empty collection", () => {
    expect(indexBackfill([], [], FIELDS)).toEqual({ put: [], drop: [] });
  });
});

describe("sameValue", () => {
  it("is Firestore's equality, not JSON's", () => {
    expect(sameValue(Number.NaN, Number.NaN)).toBe(true);
    expect(sameValue(Number.NaN, null)).toBe(false);
    expect(sameValue(null, Number.NaN)).toBe(false);
    expect(sameValue({ a: 1, b: [1, { c: "x" }] }, { b: [1, { c: "x" }], a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue([1, 2], [2, 1])).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
    expect(sameValue(1, "1")).toBe(false);
    expect(sameValue(undefined, null)).toBe(false);
    expect(sameValue(new Date(1), new Date(1))).toBe(true);
    expect(sameValue(new Date(1), new Date(2))).toBe(false);
    expect(sameValue(new Date(1), 1)).toBe(false);
  });

  it("asks a value the SDK gives a class to for its own equality", () => {
    // Its state is private, as the SDK's is: compared key by key, every two would look alike.
    class Stamp {
      readonly #seconds: number;
      constructor(seconds: number) {
        this.#seconds = seconds;
      }
      isEqual(other: unknown): boolean {
        return other instanceof Stamp && other.#seconds === this.#seconds;
      }
    }
    expect(sameValue(new Stamp(1), new Stamp(1))).toBe(true);
    expect(sameValue(new Stamp(1), new Stamp(2))).toBe(false);
  });

  it("does not take an instance for a plain map with the same keys", () => {
    class Point {
      constructor(readonly x: number) {}
    }
    expect(sameValue(new Point(1), { x: 1 })).toBe(false);
    expect(sameValue(new Point(1), new Point(1))).toBe(true);
  });
});

describe("retiredCopies", () => {
  const paired = (copy: string) => ({ collections: { articles: { index: { collection: copy, fields: ["title"] } }, [copy]: { indexOf: "articles" } } });

  it("names the copy an index taken out, or pointed elsewhere, leaves behind", () => {
    expect(retiredCopies(paired("article-index"), { collections: { articles: {} } })).toEqual(["article-index"]);
    expect(retiredCopies(paired("article-index"), paired("headlines"))).toEqual(["article-index"]);
  });

  it("names none that the next declaration makes a source, or a copy again", () => {
    const chain = { collections: { b: { index: { collection: "c", fields: ["title"] } }, c: { indexOf: "b" } } };
    expect(retiredCopies({ collections: { a: { index: { collection: "b", fields: ["title"] } }, b: { indexOf: "a" } } }, chain)).toEqual([]);
    const swapped = { collections: { b: { index: { collection: "a", fields: ["title"] } }, a: { indexOf: "b" } } };
    expect(retiredCopies({ collections: { a: { index: { collection: "b", fields: ["title"] } }, b: { indexOf: "a" } } }, swapped)).toEqual([]);
  });

  it("names none while the pairing stands, and none on a first publish", () => {
    expect(retiredCopies(paired("article-index"), paired("article-index"))).toEqual([]);
    expect(retiredCopies(null, paired("article-index"))).toEqual([]);
    expect(retiredCopies({ collections: { articles: {} } }, paired("article-index"))).toEqual([]);
  });
});

describe("retirementProblems", () => {
  const live = { collections: { articles: { index: { collection: "article-index", fields: ["title"] } }, "article-index": { indexOf: "articles" } } };
  const retiringTo = (copy: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    retirementProblems(live, { collections: { articles: {}, "article-index": copy }, ...extra });

  it("refuses retiring a copy whose next declaration refuses the owner's delete, naming each", () => {
    expect(retiringTo({ immutable: true })[0]).toContain("collections.article-index.immutable");
    expect(retiringTo({ sealed: ["done"] })[0]).toContain("collections.article-index.sealed");
    expect(retiringTo({}, { public: { submit: { "article-index": { mirror: "slots" } } } })[0]).toContain("public.submit.article-index.mirror");
  });

  it("lets a copy go whose next declaration leaves the owner's delete alone", () => {
    expect(retiringTo({})).toEqual([]);
    expect(retiringTo({ publishField: "published", immutable: false, sealed: [] })).toEqual([]);
    expect(retiringTo({}, { public: { submit: { articles: { mirror: "slots" } } } })).toEqual([]);
    expect(retirementProblems(live, { collections: { articles: {} } })).toEqual([]);
    expect(retirementProblems(live, live)).toEqual([]);
  });
});

describe("indexBackfillWrites", () => {
  it("stops on a source row that is not a record, rather than taking its copy for an orphan", async () => {
    const deletes: string[] = [];
    const docs: FirestoreDocs = {
      list: async (collectionPath) => (collectionPath.includes("/articles/") ? [{ id: "a", data: "not a map" }] : [{ id: "a", data: { title: "T" } }]),
      get: async () => null,
      set: async () => undefined,
      create: async () => true,
      delete: async (collectionPath, id) => {
        deletes.push(`${collectionPath}/${id}`);
        return true;
      },
      watch: () => () => undefined,
      timestamp: () => null,
    };
    const appDoc = { collections: { articles: { index: { collection: "article-index", fields: ["title"] } }, "article-index": { indexOf: "articles" } } };
    const [step] = indexBackfillWrites({ docs, email: "o@x", uid: "u" }, "a1", appDoc, appDoc);
    await expect(step?.run()).rejects.toThrow("apps/a1/collections/articles/items/a is not a document");
    expect(deletes).toEqual([]);
  });
});
