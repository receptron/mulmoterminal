// @vitest-environment node
//
// `view.page` answered in the preview, end to end on the server: an app whose front page lists the
// latest articles off their index, projected by the real `projectPublish`, read as the author.
//
// What is pinned is the join the pure tests cannot see — publish marks the index cap `paged`, the
// payload offers it on the page that reads it, and the older rows come back through THAT page's
// request, continuing the window it was handed. And the two answers that look alike and are not:
// `{ ok: false }` is "nobody looked", `{ ok: true, rows: [] }` is "there is nothing older".
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setFirestoreAccessor, setSharedCollectionsSupport, type FirestoreDocs, type FirestoreDoc } from "@mulmoclaude/core/collection/server";
import { initCollectionsBackend } from "../../../../server/backends/collections/collections.js";
import { previewSharedApp } from "../../../../server/backends/sharedApp/preview.js";
import { previewPage } from "../../../../server/backends/sharedApp/previewPage.js";
import { makeTempDir } from "../../../support/tempDir";
import { fakeServerTimestamp } from "../../../support/serverTimestamp.js";

const AID = "app-under-paging";
const OWNER = { uid: "uid-owner", email: "owner@example.com" };
const INDEX = `apps/${AID}/collections/article-index/items`;

/** Reads only: a preview writes nothing, and these tests ask it for nothing else. */
class ReadOnlyDocs implements FirestoreDocs {
  timestamp = fakeServerTimestamp;
  readonly store = new Map<string, Map<string, Record<string, unknown>>>();
  denyLists = false;

  list = (collectionPath: string): Promise<FirestoreDoc[]> => {
    if (this.denyLists && collectionPath.includes("/collections/")) return Promise.reject(Object.assign(new Error("denied"), { code: "permission-denied" }));
    return Promise.resolve([...(this.store.get(collectionPath) ?? new Map())].map(([id, data]) => ({ id, data })));
  };

  get = (collectionPath: string, docId: string): Promise<unknown | null> => {
    const found = this.store.get(collectionPath)?.get(docId);
    if (collectionPath === "apps" && found === undefined) return Promise.reject(Object.assign(new Error("refused"), { code: "permission-denied" }));
    return Promise.resolve(found ?? null);
  };

  create = (): Promise<boolean> => Promise.resolve(true);
  set = (): Promise<void> => Promise.resolve();
  delete = (): Promise<boolean> => Promise.resolve(true);
  watch = (): (() => void) => () => {};
}

let docs = new ReadOnlyDocs();
let root = "";

const field = (label: string) => ({ type: "string", label });

function writeSchema(cid: string, fields: Record<string, unknown>): void {
  mkdirSync(path.join(root, ".claude", "skills", cid), { recursive: true });
  const schema = {
    title: cid,
    icon: "star",
    primaryKey: "id",
    storage: { type: "firestore" },
    fields: { id: { ...field("ID"), primary: true, required: true }, ...fields },
  };
  writeFileSync(path.join(root, ".claude", "skills", cid, "schema.json"), JSON.stringify(schema));
}

/** The magazine sharedapp's own suite marks `paged`: the front page reads the index, capped at 2. */
const magazine = {
  aid: AID,
  name: "Magazine",
  members: { [OWNER.email]: { "*": "owner" } },
  collections: {
    articles: { submitOnly: true, index: { collection: "article-index", fields: ["title", "lede", "publishedAt"] } },
    "article-index": { indexOf: "articles" },
  },
  public: {
    enabled: true,
    read: ["articles", "article-index"],
    submit: {
      articles: {
        auth: "verifiedEmail",
        idFrom: "slug",
        idField: "slug",
        audience: "participant",
        stampField: "publishedAt",
        createFields: ["slug", "title", "lede", "prose", "publishedAt"],
        maxBytes: { prose: 60_000, title: 200, lede: 800 },
      },
    },
  },
  views: [
    {
      id: "public",
      audience: "public",
      path: "views/home.html",
      collections: ["article-index"],
      limit: { "article-index": 2 },
      article: { collection: "articles", title: "title", body: "prose", summary: "lede" },
    },
  ],
};

const stamped = (seconds: number) => ({ seconds, nanoseconds: 0 });
const FRONT = "public:public";

describe("paging a capped index in the preview", () => {
  beforeAll(() => {
    initCollectionsBackend({ workspace: makeTempDir("mt-paging-ws-") });
    setSharedCollectionsSupport(true);
    setFirestoreAccessor(() => ({ docs, email: OWNER.email, uid: OWNER.uid }));
  });

  beforeEach(() => {
    docs = new ReadOnlyDocs();
    root = makeTempDir("mt-paging-");
    const publishedAt = { type: "datetime", label: "Published" };
    writeSchema("articles", { slug: field("Slug"), title: field("Title"), lede: field("Lede"), prose: field("Prose"), publishedAt });
    writeSchema("article-index", { title: field("Title"), lede: field("Lede"), publishedAt });
    mkdirSync(path.join(root, "views"), { recursive: true });
    writeFileSync(path.join(root, "views", "home.html"), "<h1>Front page</h1>");
    writeFileSync(path.join(root, "app.json"), JSON.stringify(magazine));
    docs.store.set("apps", new Map([[AID, { owner: OWNER.uid, members: { [OWNER.email]: { "*": "owner" } }, memberEmails: [OWNER.email] }]]));
    // m3 and m4 share a stamp, so the first boundary falls inside a tie.
    const stamps: Record<string, number> = { m1: 100, m2: 200, m3: 300, m4: 300, m5: 500 };
    docs.store.set(INDEX, new Map(Object.entries(stamps).map(([id, at]) => [id, { title: id, lede: "", publishedAt: stamped(at) }])));
  });

  it("offers the index on the page that reads it, and hands that page the newest window", async () => {
    const preview = await previewSharedApp(root);
    // The problems, if any, are the assertion's message: a fixture publish refuses fails here by name.
    expect(preview.ok ? "ok" : JSON.stringify(preview)).toBe("ok");
    if (!preview.ok) return;
    expect(preview.pages.find((page) => page.id === "public")?.paged).toEqual(["article-index"]);
    expect(preview.datasets[FRONT]?.["article-index"]?.map((row) => row.id)).toEqual(["m5", "m4"]);
  });

  it("continues past the window the page holds, each row once, and says when it has ended", async () => {
    const second = await previewPage(root, { key: FRONT, cid: "article-index", after: "m4" });
    expect(second).toMatchObject({ ok: true, more: true });
    expect(second.ok && second.rows.map((row) => row.id)).toEqual(["m3", "m2"]);
    const last = await previewPage(root, { key: FRONT, cid: "article-index", after: "m2" });
    expect(last).toMatchObject({ ok: true, more: false });
    expect(last.ok && last.rows.map((row) => row.id)).toEqual(["m1"]);
  });

  it("is nobody-looked for a collection the page may not page, a page that does not exist, or a gone cursor", async () => {
    expect(await previewPage(root, { key: FRONT, cid: "articles" })).toEqual({ ok: false });
    expect(await previewPage(root, { key: "member:desk", cid: "article-index" })).toEqual({ ok: false });
    expect(await previewPage(root, { key: FRONT, cid: "article-index", after: "gone" })).toEqual({ ok: false });
  });

  it("is nobody-looked when the read is refused, rather than an empty batch", async () => {
    docs.denyLists = true;
    expect(await previewPage(root, { key: FRONT, cid: "article-index" })).toEqual({ ok: false });
  });
});
