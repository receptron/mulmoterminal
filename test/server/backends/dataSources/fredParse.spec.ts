// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  FRED_NOTICE,
  fredObservationsUrl,
  fredRows,
  fredSearchUrl,
  fredSeriesUrl,
  parseFredIds,
  parseFredQuery,
  parseObservations,
  parseSeriesList,
  refusalOf,
} from "../../../../server/backends/dataSources/fredParse";

const KEY = "abcdefghijabcdefghijabcdefghij12";

describe("parseFredIds", () => {
  it("reads one id or several joined by commas, upper-cased", () => {
    expect(parseFredIds("UNRATE")).toEqual(["UNRATE"]);
    expect(parseFredIds(" unrate , cpiaucsl,BAMLH0A0HYM2 ")).toEqual(["UNRATE", "CPIAUCSL", "BAMLH0A0HYM2"]);
  });

  it.each(["", "UN RATE", "UNRATE,", "UNRATE,unrate", "A/B", "A&api_key=x", "X".repeat(41), Array.from({ length: 11 }, (_, n) => `S${n}`).join(",")])(
    "refuses %j",
    (id) => {
      expect(parseFredIds(id)).toBeNull();
    },
  );

  it("takes ten", () => {
    expect(parseFredIds(Array.from({ length: 10 }, (_, n) => `S${n}`).join(","))).toHaveLength(10);
  });
});

describe("parseFredQuery", () => {
  it("keeps words and refuses nothing or too much", () => {
    expect(parseFredQuery(" unemployment rate ")).toBe("unemployment rate");
    expect(parseFredQuery(" ")).toBeNull();
    expect(parseFredQuery("x".repeat(201))).toBeNull();
  });
});

describe("the request URLs", () => {
  it("ask for JSON with the key, and encode what the user typed", () => {
    const search = new URL(fredSearchUrl(KEY, "10-year treasury & more"));
    expect(search.origin + search.pathname).toBe("https://api.stlouisfed.org/fred/series/search");
    expect(Object.fromEntries(search.searchParams)).toEqual({
      search_text: "10-year treasury & more",
      order_by: "popularity",
      limit: "20",
      api_key: KEY,
      file_type: "json",
    });
    expect(Object.fromEntries(new URL(fredSeriesUrl(KEY, "UNRATE")).searchParams)).toEqual({ series_id: "UNRATE", api_key: KEY, file_type: "json" });
  });

  it("bound the observations by whole years only when years are given", () => {
    const all = new URL(fredObservationsUrl(KEY, "UNRATE", null));
    expect(all.pathname).toBe("/fred/series/observations");
    expect(all.searchParams.has("observation_start")).toBe(false);
    const some = new URL(fredObservationsUrl(KEY, "UNRATE", [2015, 2024]));
    expect(some.searchParams.get("observation_start")).toBe("2015-01-01");
    expect(some.searchParams.get("observation_end")).toBe("2024-12-31");
  });
});

describe("refusalOf", () => {
  it("is null for a 200 without an error", () => {
    expect(refusalOf({ seriess: [] }, 200)).toBeNull();
  });

  it("quotes FRED's message, with the status", () => {
    expect(refusalOf({ error_code: 400, error_message: "Bad Request.  Variable api_key is not set." }, 400)).toBe(
      "FRED refused the request (status 400): Bad Request.  Variable api_key is not set.",
    );
    expect(refusalOf({ error_code: 400, error_message: "Bad Request." }, 200)).toBe("FRED refused the request (status 200): Bad Request.");
    expect(refusalOf("<html>", 502)).toBe("FRED refused the request (status 502)");
  });
});

const UNRATE = {
  id: "UNRATE",
  title: "Unemployment Rate",
  observation_start: "1948-01-01",
  observation_end: "2026-11-01",
  frequency: "Monthly",
  units: "Percent",
  seasonal_adjustment: "Seasonally Adjusted",
  seasonal_adjustment_short: "SA",
  last_updated: "2026-12-05 07:46:02-06",
  notes: "The unemployment rate represents ...",
};

describe("parseSeriesList", () => {
  it("reads each series, marks a copyrighted one, and keeps the total", () => {
    const answer = {
      count: 1234,
      seriess: [UNRATE, { ...UNRATE, id: "BAMLH0A0HYM2", notes: "Copyright, 2026, ICE Data Indices." }, { title: "no id" }, "junk"],
    };
    const list = parseSeriesList(answer);
    expect(list.total).toBe(1234);
    expect(list.series.map((one) => [one.id, one.copyrighted])).toEqual([
      ["UNRATE", false],
      ["BAMLH0A0HYM2", true],
    ]);
    expect(list.series[0]).toEqual({
      id: "UNRATE",
      title: "Unemployment Rate",
      units: "Percent",
      frequency: "Monthly",
      seasonalAdjustment: "SA",
      start: "1948-01-01",
      end: "2026-11-01",
      lastUpdated: "2026-12-05 07:46:02-06",
      copyrighted: false,
    });
  });

  it("is empty for an answer without series, and never counts fewer than it holds", () => {
    expect(parseSeriesList({})).toEqual({ series: [], total: 0 });
    expect(parseSeriesList({ count: 0, seriess: [UNRATE] }).total).toBe(1);
  });
});

describe("parseObservations and fredRows", () => {
  it("keep each date, a missing value as blank", () => {
    const points = parseObservations({
      observations: [{ realtime_start: "x", date: "2024-01-01", value: "3.7" }, { date: "2024-02-01", value: "." }, { value: "1" }, "junk"],
    });
    expect(points).toEqual([
      { date: "2024-01-01", value: "3.7" },
      { date: "2024-02-01", value: "" },
    ]);
    const series = parseSeriesList({ seriess: [UNRATE] }).series[0];
    if (!series) throw new Error("no series");
    expect(fredRows([{ series, points }])).toEqual([
      ["UNRATE", "Unemployment Rate", "Percent", "2024-01-01", "3.7"],
      ["UNRATE", "Unemployment Rate", "Percent", "2024-02-01", ""],
    ]);
    expect(parseObservations({})).toEqual([]);
  });
});

describe("FRED_NOTICE", () => {
  it("carries the sentence and the link FRED's terms ask for", () => {
    expect(FRED_NOTICE).toContain("This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.");
    expect(FRED_NOTICE).toContain("https://fred.stlouisfed.org/docs/api/terms_of_use.html");
  });
});
