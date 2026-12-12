// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  BOJ_DATABASES,
  MAX_FETCH_CODES,
  MetadataReader,
  bojRows,
  databasesFor,
  formatPeriod,
  normalizeWords,
  parseBojData,
  parseBojId,
  parseBojQuery,
  parseYears,
  isMixedFrequencyRefusal,
  refusalOf,
  type BojSeriesData,
} from "../../../../server/backends/dataSources/bojParse";

describe("parseBojQuery", () => {
  it("takes a leading database code, in any case, and folds the rest", () => {
    expect(parseBojQuery("FM08 ドル 円")).toEqual({ database: { db: "FM08", name: "外国為替市況" }, words: ["ドル", "円"] });
    expect(parseBojQuery("  co　業況  ＤＩ ")).toMatchObject({ database: { db: "CO" }, words: ["業況", "di"] });
    expect(parseBojQuery("FM08")).toMatchObject({ database: { db: "FM08" }, words: [] });
  });

  it("keeps every word when the first is not a database", () => {
    expect(parseBojQuery("為替 ドル")).toEqual({ database: null, words: ["為替", "ドル"] });
    expect(parseBojQuery("FM99 ドル")).toEqual({ database: null, words: ["fm99", "ドル"] });
    expect(parseBojQuery("")).toEqual({ database: null, words: [] });
  });
});

describe("databasesFor", () => {
  it("names the databases whose names hold a word", () => {
    expect(databasesFor(["為替"]).map((database) => database.db)).toEqual(["FM08", "FM09"]);
    expect(databasesFor(["物価", "短観"]).map((database) => database.db)).toEqual(["CO", "PR01", "PR03", "PR04"]);
  });

  it("lists every database when no word fits or none is given", () => {
    expect(databasesFor(["zzz"])).toBe(BOJ_DATABASES);
    expect(databasesFor([])).toBe(BOJ_DATABASES);
  });

  it("holds the fifty databases of the manual, each code once", () => {
    expect(BOJ_DATABASES).toHaveLength(50);
    expect(new Set(BOJ_DATABASES.map((database) => database.db)).size).toBe(50);
  });
});

describe("parseBojId", () => {
  it("reads a database and its series codes, upper-cased", () => {
    expect(parseBojId("FM08'FXERD01")).toEqual({ db: "FM08", codes: ["FXERD01"] });
    expect(parseBojId(" fm08'fxerd01, FXERD04 ")).toEqual({ db: "FM08", codes: ["FXERD01", "FXERD04"] });
    expect(parseBojId("IR01'MADR1Z@D")).toEqual({ db: "IR01", codes: ["MADR1Z@D"] });
    expect(parseBojId("FF'FOF_FFAS100A100")).toEqual({ db: "FF", codes: ["FOF_FFAS100A100"] });
    expect(parseBojId("BIS'A%B")).toEqual({ db: "BIS", codes: ["A%B"] });
  });

  it.each([
    ["", "empty"],
    ["FXERD01", "no database"],
    ["XX99'FXERD01", "an unknown database"],
    ["FM08'", "no code"],
    ["FM08'FXERD01,", "an empty code"],
    ["FM08'FXERD01,FXERD01", "a repeated code"],
    ["FM08'FX ERD01", "a space inside a code"],
    ["FM08'FXERD01'X", "a second quote"],
    ["FM08’FXERD01", "a typographic quote"],
    ["FM08'<script>", "symbols the API refuses"],
    [`FM08'${"A".repeat(41)}`, "a code too long"],
  ])("refuses %j (%s)", (text) => {
    expect(parseBojId(text)).toBeNull();
  });

  it("takes up to the most codes one fetch allows", () => {
    const codes = (count: number): string => Array.from({ length: count }, (_, index) => `C${index}`).join(",");
    expect(parseBojId(`FM08'${codes(MAX_FETCH_CODES)}`)?.codes).toHaveLength(MAX_FETCH_CODES);
    expect(parseBojId(`FM08'${codes(MAX_FETCH_CODES + 1)}`)).toBeNull();
  });
});

describe("parseYears", () => {
  it("reads a year or a span", () => {
    expect(parseYears("2024")).toEqual([2024, 2024]);
    expect(parseYears(" 2015-2024 ")).toEqual([2015, 2024]);
  });

  it.each(["", "24", "202401", "2024-2015", "2015-2020-2024", "2015-", "abcd"])("refuses %j", (text) => {
    expect(parseYears(text)).toBeNull();
  });
});

const HEADER =
  "SERIES_CODE,NAME_OF_TIME_SERIES_J,NAME_OF_TIME_SERIES,UNIT_J,UNIT,FREQUENCY,CATEGORY_J,CATEGORY,LAYER1,LAYER2,LAYER3,LAYER4,LAYER5,START_OF_THE_TIME_SERIES,END_OF_THE_TIME_SERIES,LAST_UPDATE,NOTES_J,NOTES";
const PREAMBLE = ["STATUS,200", "MESSAGEID,M181000I", "MESSAGE,正常に終了しました。", "DATE,2026-12-12T5:00:47.469+09:00", "DB,FM08"];
const SERIES = [
  ",外国為替相場状況(日次）,Foreign Exchange Rates (Daily),,,,,,1,0,0,0,0,,,,,",
  "FXERD01,東京市場　ドル・円　スポット　9時時点,US.Dollar/Yen Spot Rate,￥／＄,Yen per U.S. Dollar,DAILY,外国為替市況,Foreign Exchange Rates,1,1,0,0,0,19990101,20261209,20261211,中間値。,Central rates.",
  'FXERD31,東京市場　ユーロ・円,"Euro/Yen, Tokyo",￥／ユーロ,Yen per Euro,DAILY,外国為替市況,Foreign Exchange Rates,1,2,0,0,0,19990104,20261209,20261211,,',
  "FXERM07,東京市場　ドル・円　スポット　17時時点/月中平均,US.Dollar/Yen monthly,1ドルにつき円,Yen per Dollar,MONTHLY,外国為替市況,Foreign Exchange Rates,2,1,0,0,0,197301,202611,20261203,,",
];

function read(words: string[], lines: string[], limit?: number) {
  const reader = new MetadataReader(words, limit);
  lines.forEach((line) => reader.line(line));
  return reader.result();
}

describe("MetadataReader", () => {
  it("keeps the series whose name or category holds every word, skipping headings", () => {
    const found = read(["ドル", "円"], [...PREAMBLE, HEADER, ...SERIES]);
    expect(found.ok && found.value.matches.map((series) => series.code)).toEqual(["FXERD01", "FXERM07"]);
    expect(found.ok && found.value.total).toBe(2);
    expect(found.ok && found.value.matches[0]).toEqual({
      code: "FXERD01",
      name: "東京市場　ドル・円　スポット　9時時点",
      unit: "￥／＄",
      frequency: "DAILY",
      category: "外国為替市況",
      start: "19990101",
      end: "20261209",
      lastUpdate: "20261211",
    });
  });

  it("reads a quoted field holding a comma without shifting the columns", () => {
    const found = read(["ユーロ"], [...PREAMBLE, HEADER, ...SERIES]);
    expect(found.ok && found.value.matches.map((series) => [series.code, series.unit, series.frequency])).toEqual([["FXERD31", "￥／ユーロ", "DAILY"]]);
  });

  it("matches words by width and case, and in the category", () => {
    const halfWidth = read([normalizeWords("ﾄﾞﾙ")], [HEADER, ...SERIES]);
    expect(halfWidth.ok && halfWidth.value.total).toBe(2);
    const byCategory = read([normalizeWords("外国為替")], [HEADER, ...SERIES]);
    expect(byCategory.ok && byCategory.value.total).toBe(3);
  });

  it("lists every series for no words, and counts past the limit", () => {
    const found = read([], [HEADER, ...SERIES], 2);
    expect(found.ok && found.value.matches.map((series) => series.code)).toEqual(["FXERD01", "FXERD31"]);
    expect(found.ok && found.value.total).toBe(3);
  });

  it("refuses an answer with no header, or a header missing a column", () => {
    expect(read([], ["not a list", "FXERD01,x"])).toEqual({ ok: false, error: "the list of series has no header the Bank's manual describes" });
    expect(read([], [HEADER.replace("UNIT_J", "UNIT_X"), ...SERIES]).ok).toBe(false);
    expect(read([], [])).toMatchObject({ ok: false });
  });

  it("ignores blank lines", () => {
    const found = read([], ["", HEADER, "", ...SERIES, ""]);
    expect(found.ok && found.value.total).toBe(3);
  });
});

describe("isMixedFrequencyRefusal", () => {
  it("is the Bank's refusal of codes of different frequencies, and nothing else", () => {
    expect(isMixedFrequencyRefusal({ STATUS: 400, MESSAGEID: "M181014E" })).toBe(true);
    expect(isMixedFrequencyRefusal({ STATUS: 400, MESSAGEID: "M181013E" })).toBe(false);
    expect(isMixedFrequencyRefusal({ STATUS: 400 })).toBe(false);
    expect(isMixedFrequencyRefusal(null)).toBe(false);
    expect(isMixedFrequencyRefusal("M181014E")).toBe(false);
  });
});

describe("refusalOf", () => {
  it("is null for a success and the message for a refusal", () => {
    expect(refusalOf({ STATUS: 200 })).toBeNull();
    expect(refusalOf({ STATUS: 400, MESSAGEID: "M181013E", MESSAGE: "指定した系列コードは存在しません。：1番目のコード" })).toBe(
      "the Bank of Japan refused the request (status 400): 指定した系列コードは存在しません。：1番目のコード",
    );
    expect(refusalOf({ STATUS: "503" })).toBe("the Bank of Japan refused the request (status 503): ");
    expect(refusalOf({})).toBe("the Bank of Japan refused the request (status ?): ");
  });

  it.each([null, "text", 42, []])("does not understand %j", (answer) => {
    expect(refusalOf(answer)).toBe("the Bank of Japan's answer was not understood");
  });
});

const ANSWER = {
  STATUS: 200,
  MESSAGEID: "M181000I",
  MESSAGE: "正常に終了しました。",
  DATE: "2026-12-12T12:52:11.749+09:00",
  PARAMETER: { FORMAT: "JSON", LANG: "JP", DB: "FM08", STARTDATE: "202611", ENDDATE: "", STARTPOSITION: "" },
  NEXTPOSITION: null,
  RESULTSET: [
    {
      SERIES_CODE: "FXERD01",
      NAME_OF_TIME_SERIES_J: "東京市場　ドル・円　スポット　9時時点",
      UNIT_J: "￥／＄",
      FREQUENCY: "DAILY",
      CATEGORY_J: "外国為替市況",
      LAST_UPDATE: 20261211,
      VALUES: { SURVEY_DATES: [20261101, 20261102, 20261103], VALUES: [null, 157.68, "x"] },
    },
    { SERIES_CODE: 7 },
    "junk",
  ],
};

describe("parseBojData", () => {
  it("reads each series and its points, a missing or non-numeric value as null", () => {
    expect(parseBojData(ANSWER)).toEqual({
      ok: true,
      value: {
        nextPosition: null,
        series: [
          {
            code: "FXERD01",
            name: "東京市場　ドル・円　スポット　9時時点",
            unit: "￥／＄",
            frequency: "DAILY",
            lastUpdate: "20261211",
            points: [
              { date: "20261101", value: null },
              { date: "20261102", value: 157.68 },
              { date: "20261103", value: null },
            ],
          },
        ],
      },
    });
  });

  it("reads where the next page starts", () => {
    expect(parseBojData({ ...ANSWER, NEXTPOSITION: 160 })).toMatchObject({ ok: true, value: { nextPosition: 160 } });
    expect(parseBojData({ ...ANSWER, NEXTPOSITION: "160" })).toMatchObject({ ok: true, value: { nextPosition: null } });
  });

  it("answers no series for a success with none, and no points for a series without values", () => {
    expect(parseBojData({ STATUS: 200 })).toEqual({ ok: true, value: { series: [], nextPosition: null } });
    const bare = parseBojData({ STATUS: 200, RESULTSET: [{ SERIES_CODE: "A", VALUES: { SURVEY_DATES: [1] } }] });
    expect(bare.ok && bare.value.series[0]?.points).toEqual([]);
  });

  it("passes a refusal through", () => {
    expect(parseBojData({ STATUS: 400, MESSAGE: "bad" })).toEqual({ ok: false, error: "the Bank of Japan refused the request (status 400): bad" });
  });
});

describe("formatPeriod", () => {
  it.each([
    ["DAILY", "20261102", "2026-11-02"],
    ["WEEKLY(MONDAY)", "20261102", "2026-11-02"],
    ["MONTHLY", "202611", "2026-11"],
    ["QUARTERLY", "202602", "2026Q2"],
    ["SEMIANNUAL", "202601", "2026H1"],
    ["SEMIANNUAL(SEP)", "202502", "FY2025H2"],
    ["ANNUAL", "2025", "2025"],
    ["ANNUAL(MAR)", "2025", "FY2025"],
  ])("writes %s %s as %s", (frequency, date, expected) => {
    expect(formatPeriod(frequency, date)).toBe(expected);
  });

  it.each([
    ["MONTHLY", "2026"],
    ["DAILY", "202611"],
    ["QUARTERLY", "2026Q1"],
    ["", "202611"],
    ["HOURLY", "2026110201"],
    ["MONTHLY", ""],
  ])("leaves %s %j as given", (frequency, date) => {
    expect(formatPeriod(frequency, date)).toBe(date);
  });
});

describe("bojRows", () => {
  const series = (code: string, frequency: string, dates: string[]): BojSeriesData => ({
    code,
    name: `name ${code}`,
    unit: "円",
    frequency,
    lastUpdate: "20261211",
    points: dates.map((date, index) => ({ date, value: index === 1 ? null : index + 0.5 })),
  });

  it("is one row per series and period, a missing value blank", () => {
    expect(bojRows([series("A", "MONTHLY", ["202412", "202501"]), series("B", "ANNUAL(MAR)", ["2024"])], null)).toEqual([
      ["A", "name A", "円", "2024-12", "0.5"],
      ["A", "name A", "円", "2025-01", ""],
      ["B", "name B", "円", "FY2024", "0.5"],
    ]);
  });

  it("keeps only the years asked for, by the period's year", () => {
    const rows = bojRows([series("A", "QUARTERLY", ["202304", "202401", "202402", "202501"])], [2024, 2024]);
    expect(rows.map((row) => row[3])).toEqual(["2024Q1", "2024Q2"]);
    expect(bojRows([series("A", "DAILY", ["20231231"])], [2024, 2025])).toEqual([]);
  });

  it("is empty for no series", () => {
    expect(bojRows([], null)).toEqual([]);
  });
});
