// @vitest-environment node
//
// The roster's store writes through core's `docs`, which knows nothing of `index`. In a collection
// that declares one, the rules refuse a create, a replace or a delete that leaves the copy behind,
// so the wrapper must send each as the pair — and leave every other write to core untouched.
import { describe, expect, it } from "vitest";
import type { FirestoreDocs } from "@mulmoclaude/core/collection/server";
import type { CollectionSchema } from "@mulmoclaude/core/collection";
import { AuthoredAppZ, projectApp } from "@receptron/sharedapp";
import { countedDocs, indexedDocs, type CommitCounted } from "../../../../server/backends/collections/sharedCollections.js";
import type { CountedCreate } from "../../../../server/backends/sharedApp/countedCreate.js";
import { indexIn } from "../../../../server/backends/sharedApp/indexCopy.js";
import type { DocAt, IndexedCommit } from "../../../../server/backends/sharedApp/indexedCommit.js";
import { submitSpecOf } from "../../../../server/backends/sharedApp/submitSpec.js";

const ARTICLES = "apps/a1/collections/articles/items";
const COPIES = "apps/a1/collections/article-index/items";
const INDEX = { collection: "article-index", fields: ["title", "publishedAt"] };
const indexed = { collections: { articles: { index: INDEX }, "article-index": { indexOf: "articles" } } };
const record = { title: "T", body: "# body", publishedAt: 1 };

type Call = { op: string; args: unknown[] };

/** Core's adapter and the paired commit, recording what reached each. */
function harness(appDoc: unknown, held = false, at: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const record =
    (op: string) =>
    async (...args: unknown[]) => {
      calls.push({ op, args });
      return true;
    };
  const docs: FirestoreDocs = {
    list: async () => [],
    get: async (collectionPath) => {
      const found = collectionPath === "apps" ? appDoc : (at[collectionPath] ?? null);
      if (found instanceof Error) throw found;
      return found;
    },
    set: async (...args) => {
      calls.push({ op: "core.set", args });
    },
    create: record("core.create"),
    delete: record("core.delete"),
    watch: () => () => undefined,
    timestamp: () => null,
  };
  const commit: IndexedCommit = {
    create: async (item: DocAt, data, copy: DocAt, copyData) => {
      calls.push({ op: "pair.create", args: [item, data, copy, copyData] });
      return !held;
    },
    set: async (item: DocAt, data, copy: DocAt, copyData) => {
      calls.push({ op: "pair.set", args: [item, data, copy, copyData] });
    },
    delete: async (item: DocAt, copy: DocAt) => {
      calls.push({ op: "pair.delete", args: [item, copy] });
      return true;
    },
  };
  return { calls, docs: indexedDocs(docs, commit) };
}

const pairArgs = (data: Record<string, unknown>) => [
  { collectionPath: ARTICLES, id: "a1" },
  data,
  { collectionPath: COPIES, id: "a1" },
  { title: "T", publishedAt: 1 },
];
const refusal = Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });

describe("indexIn", () => {
  it("reads the declared copy, and nothing that is not one", () => {
    expect(indexIn(indexed, "articles")).toEqual(INDEX);
    expect(indexIn(indexed, "article-index")).toBe("absent");
    expect(indexIn({ collections: {} }, "articles")).toBe("absent");
    expect(indexIn(null, "articles")).toBe("absent");
    expect(indexIn({ collections: { articles: { index: { collection: "article-index" } } } }, "articles")).toBe("malformed");
    expect(indexIn({ collections: { articles: { index: { collection: "article-index", fields: ["title", 7] } } } }, "articles")).toBe("malformed");
  });
});

describe("indexedDocs", () => {
  it("creates the record and its copy as one commit", async () => {
    const run = harness(indexed);
    expect(await run.docs.create(ARTICLES, "a1", record)).toBe(true);
    expect(run.calls).toEqual([{ op: "pair.create", args: pairArgs(record) }]);
  });

  it("answers false, like core, when the record's id is held", async () => {
    const run = harness(indexed, true);
    expect(await run.docs.create(ARTICLES, "a1", record)).toBe(false);
  });

  it("replaces the record and its copy as one commit", async () => {
    const run = harness(indexed);
    await run.docs.set(ARTICLES, "a1", record);
    expect(run.calls).toEqual([{ op: "pair.set", args: pairArgs(record) }]);
  });

  it("deletes the record and its copy as one commit", async () => {
    const run = harness(indexed);
    expect(await run.docs.delete(ARTICLES, "a1")).toBe(true);
    expect(run.calls).toEqual([
      {
        op: "pair.delete",
        args: [
          { collectionPath: ARTICLES, id: "a1" },
          { collectionPath: COPIES, id: "a1" },
        ],
      },
    ]);
  });

  it("leaves a collection with no copy, and every other path, to core", async () => {
    const run = harness({ collections: { articles: {} } });
    await run.docs.create(ARTICLES, "a1", record);
    await run.docs.set(ARTICLES, "a1", record);
    await run.docs.delete(ARTICLES, "a1");
    await run.docs.set("apps/a1/counters", "articles", { count: 0 });
    expect(run.calls.map((call) => call.op)).toEqual(["core.create", "core.set", "core.delete", "core.set"]);
  });

  it("reads the declaration off the schema document when the app document is closed to this writer", async () => {
    // A role on `articles` alone: `apps/a1` is refused, `apps/a1/collections/articles` is not.
    const run = harness(refusal, false, { "apps/a1/collections": { publishedSchema: {}, index: INDEX } });
    await run.docs.set(ARTICLES, "a1", record);
    expect(await run.docs.delete(ARTICLES, "a1")).toBe(true);
    expect(run.calls.map((call) => call.op)).toEqual(["pair.set", "pair.delete"]);
    expect(run.calls[0]?.args).toEqual(pairArgs(record));
  });

  it("pairs off the schema document publish actually writes", async () => {
    // The document built by the package's own projection, not a hand-written one: the fallback is
    // only as good as what publish puts there.
    const app = AuthoredAppZ.parse({ aid: "a1", members: { "owner@mag.example": { "*": "owner" } }, collections: indexed.collections });
    const schema: CollectionSchema = { title: "t", icon: "star", primaryKey: "id", fields: { id: { type: "string", label: "ID", primary: true } } };
    const published = projectApp(app, [{ cid: "articles", schema }], { uid: "u", email: "owner@mag.example", publishedAt: 1 }, null);
    const run = harness(refusal, false, { "apps/a1/collections": published.schemas.find((entry) => entry.cid === "articles")?.doc });
    await run.docs.set(ARTICLES, "a1", record);
    expect(run.calls).toEqual([{ op: "pair.set", args: pairArgs(record) }]);
  });

  it("writes as core does when neither document names a copy, or the schema document is closed too", async () => {
    const unpublished = harness(refusal, false, { "apps/a1/collections": { publishedSchema: {} } });
    await unpublished.docs.set(ARTICLES, "a1", record);
    expect(unpublished.calls.map((call) => call.op)).toEqual(["core.set"]);
    const closed = harness(refusal, false, { "apps/a1/collections": refusal });
    await closed.docs.set(ARTICLES, "a1", record);
    expect(closed.calls.map((call) => call.op)).toEqual(["core.set"]);
  });

  it("stops on a schema document that cannot be read for any other reason", async () => {
    const run = harness(refusal, false, { "apps/a1/collections": new Error("unavailable") });
    await expect(run.docs.set(ARTICLES, "a1", record)).rejects.toThrow("unavailable");
    expect(run.calls).toEqual([]);
  });

  it("refuses a malformed declaration on the schema document as on the app document", async () => {
    const run = harness(refusal, false, { "apps/a1/collections": { index: { collection: "article-index" } } });
    await expect(run.docs.set(ARTICLES, "a1", record)).rejects.toThrow("collections.articles.index");
    expect(run.calls).toEqual([]);
  });

  it("writes nothing for a declaration the rules cannot satisfy, and says which", async () => {
    const run = harness({ collections: { articles: { index: { collection: "article-index" } } } });
    await expect(run.docs.set(ARTICLES, "a1", record)).rejects.toThrow("collections.articles.index");
    expect(run.calls).toEqual([]);
  });
});

describe("countedDocs over an indexed, counted collection", () => {
  it("stages the copy inside the counted transaction", async () => {
    const counted: CountedCreate[] = [];
    const commit: CommitCounted = async (create) => {
      counted.push(create);
      return "created";
    };
    const run = harness({ collections: { articles: { capacity: 3, index: INDEX } } });
    expect(await countedDocs(run.docs, commit).create(ARTICLES, "a1", record)).toBe(true);
    expect(counted).toEqual([
      {
        aid: "a1",
        cid: "articles",
        itemsPath: ARTICLES,
        id: "a1",
        record,
        capacity: 3,
        checkHeld: true,
        index: { itemsPath: COPIES, id: "a1", record: { title: "T", publishedAt: 1 } },
      },
    ]);
    expect(run.calls).toEqual([]);
  });
});

describe("countedDocs for a writer who cannot open the app document", () => {
  const unseen = (counter: unknown) => {
    const counted: CountedCreate[] = [];
    const commit: CommitCounted = async (create) => {
      counted.push(create);
      return "created";
    };
    const run = harness(refusal, false, { "apps/a1/collections": { index: INDEX }, "apps/a1/counters": counter });
    return { counted, run, docs: countedDocs(run.docs, commit) };
  };

  it("stages the copy, read off the schema document, inside the counted transaction", async () => {
    const { counted, run, docs } = unseen({ count: 0 });
    expect(await docs.create(ARTICLES, "a1", record)).toBe(true);
    expect(counted.map((create) => create.index)).toEqual([{ itemsPath: COPIES, id: "a1", record: { title: "T", publishedAt: 1 } }]);
    expect(run.calls).toEqual([]);
  });

  it("pairs the plain create of an uncounted collection too", async () => {
    const { counted, run, docs } = unseen(null);
    expect(await docs.create(ARTICLES, "a1", record)).toBe(true);
    expect(counted).toEqual([]);
    expect(run.calls).toEqual([{ op: "pair.create", args: pairArgs(record) }]);
  });

  it("pairs the plain create it falls back to when the counted write is refused", async () => {
    const counted: CountedCreate[] = [];
    const commit: CommitCounted = async (create) => {
      counted.push(create);
      throw refusal;
    };
    const run = harness(refusal, false, { "apps/a1/collections": { index: INDEX }, "apps/a1/counters": { count: 0 } });
    expect(await countedDocs(run.docs, commit).create(ARTICLES, "a1", record)).toBe(true);
    expect(counted).toHaveLength(1);
    expect(run.calls).toEqual([{ op: "pair.create", args: pairArgs(record) }]);
  });
});

describe("submitSpecOf", () => {
  it("carries the published index, and drops one the package cannot read", () => {
    expect(submitSpecOf({ createFields: ["title"], index: INDEX }).index).toEqual(INDEX);
    expect(submitSpecOf({ createFields: ["title"] }).index).toBeUndefined();
    expect(submitSpecOf({ createFields: ["title"], index: { collection: "x" } }).index).toBeUndefined();
  });
});
