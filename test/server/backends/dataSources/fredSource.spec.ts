// @vitest-environment node
import { describe, it, expect } from "vitest";
import { fredDataset, fredSource, seriesMessage } from "../../../../server/backends/dataSources/fredSource";
import { FRED_NOTICE, type FredSeries } from "../../../../server/backends/dataSources/fredParse";

const series = (id: string, copyrighted = false): FredSeries => ({
  id,
  title: `${id} title`,
  units: "Percent",
  frequency: "Monthly",
  seasonalAdjustment: "SA",
  start: "1948-01-01",
  end: "2026-11-01",
  lastUpdated: "2026-12-05",
  copyrighted,
});

describe("seriesMessage", () => {
  it("says FRED is searched in English when nothing fits", () => {
    expect(seriesMessage({ series: [], total: 0 }, "失業率")).toContain("FRED is searched in English");
  });

  it("lists each series, marks a copyrighted one, and says when more fit", () => {
    const lines = seriesMessage({ series: [series("UNRATE"), series("BAML", true)], total: 50 }, "rate").split("\n");
    expect(lines[0]).toContain("50 fit; the 2 most popular are listed");
    expect(lines.slice(2)).toEqual([
      "UNRATE | UNRATE title | Percent | Monthly | SA | 1948-01-01 to 2026-11-01 | updated 2026-12-05",
      "BAML | BAML title | Percent | Monthly | SA | 1948-01-01 to 2026-11-01 | updated 2026-12-05 | third-party copyright",
    ]);
    expect(seriesMessage({ series: [series("UNRATE")], total: 1 }, "rate")).not.toContain("most popular are listed");
  });
});

describe("fredDataset", () => {
  const at = new Date("2026-12-12T00:00:00Z");

  it("is one long table, said with the notice FRED's terms ask for", () => {
    const dataset = fredDataset([{ series: series("UNRATE"), points: [{ date: "2024-01-01", value: "3.7" }] }], null);
    expect(dataset.tables).toEqual([
      { suffix: "", about: "", header: ["series_id", "title", "units", "date", "value"], rows: [["UNRATE", "UNRATE title", "Percent", "2024-01-01", "3.7"]] },
    ]);
    const said = dataset.describe(at).join("\n");
    expect(said).toContain(`Notice to show with the data: ${FRED_NOTICE}`);
    expect(said).toContain("a weekly date is the day its week ends");
    expect(said).not.toContain("copyright");
    expect(said).not.toContain("was asked for");
  });

  it("names the years asked for and the copyrighted series", () => {
    const said = fredDataset([{ series: series("BAML", true), points: [] }], [2020, 2024])
      .describe(at)
      .join("\n");
    expect(said).toContain("Only 2020-2024 was asked for.");
    expect(said).toContain("BAML carry a third-party copyright");
  });
});

describe("fredSource", () => {
  it("refuses an empty search and a bad id without asking FRED", async () => {
    expect(await fredSource.search("k", " ", undefined)).toEqual({ ok: false, error: "search needs words in English to look for in FRED's series" });
    expect(await fredSource.fetchDataset("k", "A/B")).toEqual({ ok: false, error: "A/B is not up to 10 FRED series ids joined by commas" });
  });
});
