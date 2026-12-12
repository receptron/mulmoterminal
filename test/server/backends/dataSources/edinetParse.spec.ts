// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  edinetDocumentUrl,
  edinetListUrl,
  filingDays,
  fiscalYearEndIn,
  isAnnualReportOf,
  latestEndedYear,
  parseDocumentList,
  parseFiscalYears,
  parseXbrlCsv,
  refusalOf,
  summaryTable,
  yearRank,
  type EdinetDoc,
} from "../../../../server/backends/dataSources/edinetParse";

const MARCH_END = { month: 3, day: 31 };
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("edinet URLs", () => {
  it("asks for a day's full list, the key escaped in the query", () => {
    const url = new URL(edinetListUrl("k y&+", "2025-06-18"));
    expect(url.origin + url.pathname).toBe("https://api.edinet-fsa.go.jp/api/v2/documents.json");
    expect(url.searchParams.get("date")).toBe("2025-06-18");
    expect(url.searchParams.get("type")).toBe("2");
    expect(url.searchParams.get("Subscription-Key")).toBe("k y&+");
  });

  it("asks for a filing's converted CSV", () => {
    const url = new URL(edinetDocumentUrl("k", "S100ABCD"));
    expect(url.pathname).toBe("/api/v2/documents/S100ABCD");
    expect(url.searchParams.get("type")).toBe("5");
  });
});

describe("refusalOf", () => {
  it.each([
    [
      { StatusCode: 401, message: "Access denied due to invalid subscription key." },
      "EDINET refused the request (status 401): Access denied due to invalid subscription key.",
    ],
    [{ StatusCode: 429, message: "Too Many Requests" }, "EDINET refused the request (status 429): Too Many Requests"],
    [{ metadata: { status: "404", message: "Not Found" } }, "EDINET refused the request (status 404): Not Found"],
    [{ metadata: {} }, "EDINET refused the request (status ?): "],
    [{}, "EDINET refused the request (status ?): "],
    ["<html>", "EDINET's answer was not understood"],
    [null, "EDINET's answer was not understood"],
  ])("explains %j", (answer, expected) => expect(refusalOf(answer)).toBe(expected));

  it("accepts a success", () => expect(refusalOf({ metadata: { status: "200", message: "OK" } })).toBeNull());
});

const listed = (over: Record<string, unknown>) => ({
  docID: "S100AAAA",
  edinetCode: "E02144",
  filerName: "トヨタ自動車株式会社",
  docTypeCode: "120",
  docDescription: "有価証券報告書－第121期(2024/04/01－2025/03/31)",
  periodStart: "2024-04-01",
  periodEnd: "2025-03-31",
  submitDateTime: "2025-06-18 15:00",
  csvFlag: "1",
  withdrawalStatus: "0",
  ...over,
});

describe("parseDocumentList", () => {
  it("reads every document, with its flags", () => {
    const answer = {
      metadata: { status: "200" },
      results: [listed({}), listed({ docID: "S100BBBB", csvFlag: "0", withdrawalStatus: "2", periodEnd: null }), "junk"],
    };
    const parsed = parseDocumentList(answer);
    expect(parsed.ok && parsed.value).toEqual([
      {
        docId: "S100AAAA",
        edinetCode: "E02144",
        filerName: "トヨタ自動車株式会社",
        docTypeCode: "120",
        docDescription: "有価証券報告書－第121期(2024/04/01－2025/03/31)",
        periodStart: "2024-04-01",
        periodEnd: "2025-03-31",
        submitDateTime: "2025-06-18 15:00",
        hasCsv: true,
        withdrawn: false,
      },
      expect.objectContaining({ docId: "S100BBBB", hasCsv: false, withdrawn: true, periodEnd: "" }),
    ]);
  });

  it("answers an empty day as no documents, and a refusal as an error", () => {
    expect(parseDocumentList({ metadata: { status: "200" } })).toEqual({ ok: true, value: [] });
    expect(parseDocumentList({ StatusCode: 401, message: "bad key" })).toEqual({ ok: false, error: "EDINET refused the request (status 401): bad key" });
  });
});

describe("isAnnualReportOf", () => {
  const doc = (over: Partial<EdinetDoc>): EdinetDoc => {
    const parsed = parseDocumentList({ metadata: { status: "200" }, results: [listed({})] });
    if (!parsed.ok || !parsed.value[0]) throw new Error("fixture");
    return { ...parsed.value[0], ...over };
  };
  it("is the company's annual report, not withdrawn", () => expect(isAnnualReportOf(doc({}), "E02144")).toBe(true));
  it.each([
    ["another company", { edinetCode: "E00540" }],
    ["a correction", { docTypeCode: "130" }],
    ["a quarterly report", { docTypeCode: "140" }],
    ["a withdrawn report", { withdrawn: true }],
  ])("is not %s", (_name, over) => expect(isAnnualReportOf(doc(over), "E02144")).toBe(false));
});

describe("fiscalYearEndIn", () => {
  it.each([
    [2025, MARCH_END, "2025-03-31"],
    [2024, { month: 2, day: 31 }, "2024-02-29"],
    [2025, { month: 2, day: 31 }, "2025-02-28"],
    [2025, { month: 6, day: 31 }, "2025-06-30"],
    [2025, { month: 12, day: 31 }, "2025-12-31"],
  ])("puts %d %j on %s", (year, monthDay, expected) => expect(fiscalYearEndIn(year, monthDay).toISOString().slice(0, 10)).toBe(expected));
});

describe("filingDays", () => {
  const weekday = (iso: string) => utc(iso).getUTCDay();

  it("runs from half a month past the deadline back to the day after the year end, weekdays only, latest first", () => {
    const days = filingDays(2025, MARCH_END, utc("2026-12-12"));
    expect(days[0]).toBe("2025-07-15");
    expect(days.at(-1)).toBe("2025-04-01");
    expect(days.every((day) => weekday(day) !== 0 && weekday(day) !== 6)).toBe(true);
    expect([...days].sort().reverse()).toEqual(days);
    expect(new Set(days).size).toBe(days.length);
  });

  it("ends a month-end year's window at the next month-end's deadline, not past it", () => {
    expect(filingDays(2025, { month: 11, day: 30 }, utc("2026-12-12"))[0]).toBe("2026-03-13");
    expect(filingDays(2025, { month: 8, day: 31 }, utc("2026-12-12"))[0]).toBe("2025-12-15");
  });

  it("asks about no day after today", () => {
    const days = filingDays(2026, MARCH_END, utc("2026-06-20"));
    expect(days[0]).toBe("2026-06-19");
    expect(days.every((day) => day <= "2026-06-20")).toBe(true);
  });

  it("asks about nothing for a year that has not ended, or one older than EDINET keeps", () => {
    expect(filingDays(2027, MARCH_END, utc("2026-12-12"))).toEqual([]);
    expect(filingDays(2015, MARCH_END, utc("2026-12-12"))).toEqual([]);
  });

  it("follows a December year end into the next year", () => {
    const days = filingDays(2025, { month: 12, day: 31 }, utc("2026-12-12"));
    expect(days[0]).toBe("2026-04-15");
    expect(days.at(-1)).toBe("2026-01-01");
  });
});

describe("latestEndedYear", () => {
  it.each([
    [MARCH_END, "2026-12-12", 2026],
    [MARCH_END, "2026-03-31", 2025],
    [MARCH_END, "2026-01-15", 2025],
    [{ month: 12, day: 31 }, "2026-12-12", 2025],
  ])("for %j on %s is %d", (monthDay, today, expected) => expect(latestEndedYear(monthDay, utc(today))).toBe(expected));
});

describe("parseFiscalYears", () => {
  it.each([
    ["2024", [2024]],
    ["2022-2024", [2024, 2023, 2022]],
    ["2024-2024", [2024]],
  ])("reads %j", (text, expected) => expect(parseFiscalYears(text)).toEqual(expected));
  it.each(["", "24", "2021-2024", "2024-2022", "202401", "2024-", "2022-2023-2024", "last year"])("refuses %j", (text) =>
    expect(parseFiscalYears(text)).toBeNull(),
  );
});

const HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"];
const tsv = (rows: string[][]) =>
  "\uFEFF" + [HEADER, ...rows].map((cells) => cells.map((cell) => `"${cell.replaceAll('"', '""')}"`).join("\t")).join("\r\n") + "\r\n";
const fact = (element: string, name: string, year: string, scope: string, value: string, unit = "円") => [
  element,
  name,
  "ctx",
  year,
  scope,
  "期間",
  "JPY",
  unit,
  value,
];

describe("parseXbrlCsv", () => {
  it("reads the tab-separated, quoted rows under the header", () => {
    const parsed = parseXbrlCsv(tsv([fact("jpcrp_cor:NetSales", "売上高", "当期", "連結", "1,000"), fact("x", 'say "hi"', "当期", "その他", "a\tb")]));
    expect(parsed.header).toEqual(HEADER);
    expect(parsed.rows).toEqual([fact("jpcrp_cor:NetSales", "売上高", "当期", "連結", "1,000"), fact("x", 'say "hi"', "当期", "その他", "a\tb")]);
  });

  it("answers an empty file as no rows", () => expect(parseXbrlCsv("")).toEqual({ header: [], rows: [] }));
});

describe("yearRank", () => {
  it.each([
    ["当期", 0],
    ["当期末", 0],
    ["前期", 1],
    ["前期末", 1],
    ["2期前", 2],
    ["4期前末", 4],
  ])("ranks %j as %d", (label, rank) => expect(yearRank(label)).toBe(rank));
  it("puts anything else last", () => expect(yearRank("当期首")).toBe(Number.MAX_SAFE_INTEGER));
});

describe("summaryTable", () => {
  const SALES = "jpcrp_cor:NetSalesSummaryOfBusinessResults";
  const ASSETS = "jpcrp_cor:TotalAssetsSummaryOfBusinessResults";

  it("turns the key figures into one row per item and scope, latest year first", () => {
    const csv = parseXbrlCsv(
      tsv([
        fact(SALES, "売上高", "前期", "連結", "90"),
        fact(SALES, "売上高", "当期", "連結", "100"),
        fact(SALES, "売上高", "当期", "個別", "40"),
        fact(ASSETS, "総資産額", "当期末", "連結", "500"),
        fact(ASSETS, "総資産額", "前期末", "連結", "-"),
        fact("jppfs_cor:NetSales", "売上高", "当期", "連結", "100"),
        fact("jpcrp_cor:EmployeesSummaryOfBusinessResults", "", "当期末", "連結", "12", "人"),
      ]),
    );
    expect(summaryTable(csv)).toEqual({
      header: ["項目", "連結・個別", "単位", "当期", "前期"],
      rows: [
        ["売上高", "連結", "円", "100", "90"],
        ["売上高", "個別", "円", "40", ""],
        ["総資産額", "連結", "円", "500", "-"],
        ["jpcrp_cor:EmployeesSummaryOfBusinessResults", "連結", "人", "12", ""],
      ],
    });
  });

  it("keeps the first value when an item repeats for a year", () => {
    const csv = parseXbrlCsv(tsv([fact(SALES, "売上高", "当期", "連結", "100"), fact(SALES, "売上高", "当期", "連結", "999")]));
    expect(summaryTable(csv).rows).toEqual([["売上高", "連結", "円", "100"]]);
  });

  it("is empty when the filing has no key-figures section", () => {
    expect(summaryTable(parseXbrlCsv(tsv([fact("jppfs_cor:NetSales", "売上高", "当期", "連結", "1")])))).toEqual({
      header: ["項目", "連結・個別", "単位"],
      rows: [],
    });
  });
});
