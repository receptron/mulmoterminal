// @vitest-environment node
//
// What publish writes into an `index` so the rows already there carry the copy the rules require.
// Each "writes" case is paired with the "leaves alone" case one change away: a function that put
// every row would pass every assertion about putting.
import { describe, expect, it } from "vitest";
import { indexBackfill } from "../../../../server/backends/sharedApp/indexBackfill.js";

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

  it("writes nothing for an empty collection", () => {
    expect(indexBackfill([], [], FIELDS)).toEqual({ put: [], drop: [] });
  });
});
