// @vitest-environment node
import { describe, it, expect } from "vitest";
import { estatDataUrl, estatSearchUrl, parseStatsData, parseStatsList } from "../../../../server/backends/dataSources/estatParse";
import { toCsv } from "../../../../server/backends/dataSources/tableCsv";

const okResult = { STATUS: 0, ERROR_MSG: "正常に終了しました。" };

const listAnswer = (tableInf: unknown, number = 2) => ({
  GET_STATS_LIST: { RESULT: okResult, DATALIST_INF: { NUMBER: number, TABLE_INF: tableInf } },
});

const table = (id: string, title: string) => ({
  "@id": id,
  STAT_NAME: { "@code": "00200524", $: "人口推計" },
  GOV_ORG: { "@code": "00200", $: "総務省" },
  TITLE: { "@no": "1", $: title },
  SURVEY_DATE: "202010",
  UPDATED_DATE: "2021-04-20",
});

const dataAnswer = (over: { values?: unknown; classObj?: unknown; resultInf?: unknown; note?: unknown } = {}) => ({
  GET_STATS_DATA: {
    RESULT: okResult,
    STATISTICAL_DATA: {
      RESULT_INF: over.resultInf ?? { TOTAL_NUMBER: 2, FROM_NUMBER: 1, TO_NUMBER: 2 },
      TABLE_INF: table("0003448228", "年齢別人口"),
      CLASS_INF: {
        CLASS_OBJ: over.classObj ?? [
          { "@id": "tab", "@name": "表章項目", CLASS: { "@code": "001", "@name": "人口", "@unit": "千人" } },
          {
            "@id": "area",
            "@name": "全国・都道府県",
            CLASS: [
              { "@code": "00000", "@name": "全国" },
              { "@code": "13000", "@name": "東京都" },
            ],
          },
          { "@id": "time", "@name": "時間軸（年）", CLASS: [{ "@code": "2020000000", "@name": "2020年" }] },
        ],
      },
      DATA_INF: {
        NOTE: over.note ?? { "@char": "-", $: "該当数字がないもの" },
        VALUE: over.values ?? [
          { "@tab": "001", "@area": "00000", "@time": "2020000000", $: "126146" },
          { "@tab": "001", "@area": "13000", "@time": "2020000000", $: "14047" },
        ],
      },
    },
  },
});

describe("estat URLs", () => {
  it("puts every parameter in the query, escaped", () => {
    const url = new URL(estatSearchUrl("ID&x", "人口 推計", 20, "2015-2020"));
    expect(url.origin + url.pathname).toBe("https://api.e-stat.go.jp/rest/3.0/app/json/getStatsList");
    expect(url.searchParams.get("appId")).toBe("ID&x");
    expect(url.searchParams.get("searchWord")).toBe("人口 推計");
    expect(url.searchParams.get("surveyYears")).toBe("2015-2020");
    expect(url.searchParams.get("limit")).toBe("20");
  });
  it("leaves surveyYears out when none is given", () => {
    expect(new URL(estatSearchUrl("a", "b", 1)).searchParams.has("surveyYears")).toBe(false);
  });
  it("names the table in a data request", () => {
    const url = new URL(estatDataUrl("a", "0003448228", 100000));
    expect(url.pathname.endsWith("/getStatsData")).toBe(true);
    expect(url.searchParams.get("statsDataId")).toBe("0003448228");
  });
});

describe("parseStatsList", () => {
  it("reads every table, text nodes in either form", () => {
    const parsed = parseStatsList(listAnswer([table("1", "A"), { ...table("2", "B"), TITLE: "plain title" }]));
    expect(parsed).toEqual({
      ok: true,
      value: {
        total: 2,
        tables: [
          { id: "1", title: "A", statName: "人口推計", govOrg: "総務省", surveyDate: "202010", updatedDate: "2021-04-20" },
          { id: "2", title: "plain title", statName: "人口推計", govOrg: "総務省", surveyDate: "202010", updatedDate: "2021-04-20" },
        ],
      },
    });
  });
  it("reads a single table sent as an object, not an array", () => {
    const parsed = parseStatsList(listAnswer(table("1", "only"), 1));
    expect(parsed.ok && parsed.value.tables.map((t) => t.title)).toEqual(["only"]);
  });
  it("answers no tables for status 1 (no match)", () => {
    expect(parseStatsList({ GET_STATS_LIST: { RESULT: { STATUS: 1 }, DATALIST_INF: { NUMBER: 0 } } })).toEqual({ ok: true, value: { tables: [], total: 0 } });
  });
  it("reports a refusal with e-Stat's own message", () => {
    const parsed = parseStatsList({ GET_STATS_LIST: { RESULT: { STATUS: 100, ERROR_MSG: "認証に失敗しました。" } } });
    expect(parsed).toEqual({ ok: false, error: "e-Stat refused the request (status 100): 認証に失敗しました。" });
  });
  it.each([null, "text", {}, { GET_STATS_LIST: {} }, { GET_STATS_LIST: { RESULT: { STATUS: "x" } } }])("refuses a malformed answer: %j", (answer) => {
    expect(parseStatsList(answer).ok).toBe(false);
  });
});

describe("parseStatsData", () => {
  it("turns values into one row each, codes resolved to names, unit from the class", () => {
    const parsed = parseStatsData(dataAnswer());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.header).toEqual(["表章項目", "全国・都道府県", "時間軸（年）", "単位", "値"]);
    expect(parsed.value.rows).toEqual([
      ["人口", "全国", "2020年", "千人", "126146"],
      ["人口", "東京都", "2020年", "千人", "14047"],
    ]);
    expect(parsed.value.notes).toEqual([{ symbol: "-", meaning: "該当数字がないもの" }]);
    expect(parsed.value.table.title).toBe("年齢別人口");
  });
  it("prefers the value's own unit", () => {
    const parsed = parseStatsData(dataAnswer({ values: { "@tab": "001", "@area": "00000", "@time": "2020000000", "@unit": "人", $: "1" } }));
    expect(parsed.ok && parsed.value.rows).toEqual([["人口", "全国", "2020年", "人", "1"]]);
  });
  it("drops the unit column when no row has one", () => {
    const classObj = [{ "@id": "area", "@name": "地域", CLASS: { "@code": "1", "@name": "全国" } }];
    const parsed = parseStatsData(dataAnswer({ classObj, values: [{ "@area": "1", $: "5" }] }));
    expect(parsed.ok && parsed.value).toMatchObject({ header: ["地域", "値"], rows: [["全国", "5"]] });
  });
  it("keeps an unknown code as the code, and a symbol value as text", () => {
    const parsed = parseStatsData(dataAnswer({ values: [{ "@tab": "001", "@area": "99999", "@time": "2020000000", $: "-" }] }));
    expect(parsed.ok && parsed.value.rows).toEqual([["人口", "99999", "2020年", "千人", "-"]]);
  });
  it("reports the full total when the answer stopped early", () => {
    const parsed = parseStatsData(dataAnswer({ resultInf: { TOTAL_NUMBER: 250000, NEXT_KEY: 100001 } }));
    expect(parsed.ok && parsed.value.total).toBe(250000);
  });
  it("answers no rows for a table with no values", () => {
    const parsed = parseStatsData(dataAnswer({ values: [] }));
    expect(parsed.ok && parsed.value.rows).toEqual([]);
  });
  it("reports a refusal", () => {
    expect(parseStatsData({ GET_STATS_DATA: { RESULT: { STATUS: 300, ERROR_MSG: "no table" } } })).toEqual({
      ok: false,
      error: "e-Stat refused the request (status 300): no table",
    });
  });
  it.each([undefined, [], { GET_STATS_LIST: {} }])("refuses something that is not a data answer: %j", (answer) => {
    expect(parseStatsData(answer).ok).toBe(false);
  });
});

describe("toCsv", () => {
  it("quotes only the cells that need it, doubling inner quotes", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          ["1,2", 'say "hi"'],
          ["line\nbreak", " pad"],
          ["plain", ""],
        ],
      ),
    ).toBe('a,b\n"1,2","say ""hi"""\n"line\nbreak"," pad"\nplain,\n');
  });
  it.each(["=HYPERLINK(1)", "+HYPERLINK(1)", "-HYPERLINK(1)", "@SUM(A1)", "-1+2", "+cmd", "=1"])("keeps %s as text, not a formula", (cell) => {
    expect(toCsv(["a"], [[cell]])).toBe(`a\n'${cell}\n`);
  });
  it.each(["-", "+", "@", "=", "-12", "+3", "-0.5", "-.5", "1.2e-3", "-1E+4", "126146", "X", "…"])("leaves %s as it is", (cell) => {
    expect(toCsv(["a"], [[cell]])).toBe(`a\n${cell}\n`);
  });
  it("writes a header alone when there are no rows", () => {
    expect(toCsv(["x"], [])).toBe("x\n");
  });
});
