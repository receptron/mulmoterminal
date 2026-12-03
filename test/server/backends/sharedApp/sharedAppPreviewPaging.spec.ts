// @vitest-environment node
//
// `view.page` in the preview, decided without reading anything: which collections a page may page
// through, and which rows follow the one it names. The batches have to continue the newest window
// (`capped`) exactly as the published query's cursor continues it — no row twice, none skipped.
import { describe, it, expect } from "vitest";
import { capped, inCapOrder, type PageRequest, type RequestedCollection } from "../../../../server/backends/sharedApp/preview.js";
import { pageAfter, pagedCids, pagedRequest, withPaging } from "../../../../server/backends/sharedApp/previewPaging.js";
import { seededRandom } from "../../../helpers/seededRandom";

const PAGED: RequestedCollection = { cid: "msg-index", scope: "all", limit: { rows: 2, field: "at", paged: true } };
const CAPPED: RequestedCollection = { cid: "notes", scope: "all", limit: { rows: 2, field: "at" } };

const rows = (stamps: Record<string, number>) => Object.entries(stamps).map(([id, at]) => ({ id, at }));

describe("which collections a page may page", () => {
  it("offers a marked cap on a whole-collection read, and nothing else", () => {
    expect(pagedCids([PAGED, CAPPED, { cid: "plain", scope: "all" }])).toEqual(["msg-index"]);
  });

  it("does not offer a reader's own rows, or a published-only read, even marked", () => {
    expect(pagedCids([{ ...PAGED, scope: "own", uidField: "uid" }])).toEqual([]);
    expect(pagedCids([{ ...PAGED, publishedField: "published" }])).toEqual([]);
  });

  it("marks only the pages that have one, leaving the rest as they were", () => {
    const pages = [
      { id: "public", html: "", audience: "public" as const },
      { id: "desk", html: "", audience: "member" as const },
    ];
    const requests: PageRequest[] = [
      { key: "public:public", collections: [PAGED] },
      { key: "member:desk", collections: [CAPPED] },
    ];
    const [front, desk] = withPaging(pages, requests);
    expect(front).toEqual({ ...pages[0], paged: ["msg-index"] });
    expect(desk).toEqual(pages[1]);
    expect(desk !== undefined && Object.hasOwn(desk, "paged")).toBe(false);
  });
});

describe("the request a page ask is read through", () => {
  const requests: PageRequest[] = [{ key: "public:public", collections: [PAGED, CAPPED] }];

  it("is the page's own request for that collection, with its cap", () => {
    expect(pagedRequest(requests, "public:public", "msg-index")).toEqual({ want: PAGED, cap: PAGED.limit });
  });

  it("is nothing for another page, an unmarked collection, or a name the page never asked for", () => {
    expect(pagedRequest(requests, "member:desk", "msg-index")).toBeNull();
    expect(pagedRequest(requests, "public:public", "notes")).toBeNull();
    expect(pagedRequest(requests, "public:public", "constructor")).toBeNull();
  });
});

describe("the rows after the cursor", () => {
  const ordered = inCapOrder("at", rows({ m1: 100, m2: 200, m3: 300, m4: 300, m5: 500 }));

  it("starts at the newest, and continues just past the row the page names", () => {
    expect(ordered.map((row) => row.id)).toEqual(["m5", "m4", "m3", "m2", "m1"]);
    expect(pageAfter(ordered, 2, undefined)).toEqual({ ok: true, rows: ordered.slice(0, 2), more: true });
    expect(pageAfter(ordered, 2, "m4")).toEqual({ ok: true, rows: ordered.slice(2, 4), more: true });
  });

  it("ends when nothing follows, including a batch that is exactly full", () => {
    expect(pageAfter(ordered, 2, "m2")).toEqual({ ok: true, rows: ordered.slice(4), more: false });
    expect(pageAfter(ordered, 1, "m2")).toEqual({ ok: true, rows: ordered.slice(4), more: false });
    expect(pageAfter(ordered, 2, "m1")).toEqual({ ok: true, rows: [], more: false });
    expect(pageAfter([], 2, undefined)).toEqual({ ok: true, rows: [], more: false });
  });

  it("is nobody-looked for a cursor the list does not hold, never the end of the list", () => {
    expect(pageAfter(ordered, 2, "gone")).toEqual({ ok: false });
  });

  it("walks every generated list in batches that are the newest window first, then the rest, each row once", () => {
    const random = seededRandom(142);
    Array.from({ length: 500 }).forEach(() => {
      const count = random.below(12);
      const list = Array.from({ length: count }, (_, at) => ({ id: `r${at}`, at: random.below(4) }));
      const size = 1 + random.below(4);
      const want: RequestedCollection = { cid: "x", scope: "all", limit: { rows: size, field: "at", paged: true } };
      const all = inCapOrder("at", list);
      const walked: unknown[] = [];
      const first = pageAfter(all, size, undefined);
      expect(first.ok && first.rows).toEqual(capped(want, list));
      let answer = first;
      while (answer.ok) {
        walked.push(...answer.rows);
        const last = answer.rows.at(-1);
        if (!answer.more || last === undefined) break;
        answer = pageAfter(all, size, String(last.id));
      }
      expect(walked).toEqual(all);
    });
  });
});
