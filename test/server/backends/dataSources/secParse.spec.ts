// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  companyFactsUrl,
  factRows,
  inYears,
  keyFigureRows,
  matchCompanies,
  parseCompanyFacts,
  parseTickers,
  userAgentFor,
} from "../../../../server/backends/dataSources/secParse";

describe("userAgentFor", () => {
  it("names this app and the user's email, as SEC's sample does", () => {
    expect(userAgentFor(" jane@example.com ")).toBe("MulmoTerminal jane@example.com");
  });

  it.each([
    "",
    "jane",
    "jane@example",
    "Jane Doe jane@example.com",
    "jane@example.com\r\nX-Evil: 1",
    "a@b@example.com",
    "@example.com",
    "jane@.com",
    "jane@example.",
    "jane@exa\u0000mple.com",
    `${"a".repeat(200)}@example.com`,
  ])("refuses %j", (contact) => {
    expect(userAgentFor(contact)).toBeNull();
  });
});

describe("companyFactsUrl", () => {
  it("pads the CIK to ten digits", () => {
    expect(companyFactsUrl("320193")).toBe("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
    expect(companyFactsUrl("0000320193")).toBe("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
  });
});

const TICKERS = {
  "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." },
  "1": { cik_str: 1067983, ticker: "BRK-B", title: "BERKSHIRE HATHAWAY INC" },
  "2": { cik_str: 1418121, ticker: "APLE", title: "Apple Hospitality REIT, Inc." },
  "3": { cik_str: 1067983, ticker: "BRK-A", title: "BERKSHIRE HATHAWAY INC" },
  "4": { cik_str: "x", ticker: "BAD", title: "bad" },
  "5": "junk",
  "6": { cik_str: 999, ticker: "APPLE", title: "Zeta Orchards" },
};

describe("parseTickers and matchCompanies", () => {
  const companies = parseTickers(TICKERS);

  it("keeps one entry per company with all its tickers", () => {
    expect(companies).toEqual([
      { cik: "320193", tickers: ["AAPL"], name: "Apple Inc." },
      { cik: "1067983", tickers: ["BRK-B", "BRK-A"], name: "BERKSHIRE HATHAWAY INC" },
      { cik: "1418121", tickers: ["APLE"], name: "Apple Hospitality REIT, Inc." },
      { cik: "999", tickers: ["APPLE"], name: "Zeta Orchards" },
    ]);
    expect(parseTickers(null)).toEqual([]);
  });

  it("finds a CIK by its number, with or without leading zeros", () => {
    expect(matchCompanies(companies, "0000320193").map((one) => one.cik)).toEqual(["320193"]);
    expect(matchCompanies(companies, "1").map((one) => one.cik)).toEqual([]);
  });

  it("puts an exact ticker first, then names holding every word", () => {
    expect(matchCompanies(companies, "aple").map((one) => one.cik)).toEqual(["1418121"]);
    expect(matchCompanies(companies, "apple").map((one) => one.cik)).toEqual(["999", "320193", "1418121"]);
    expect(matchCompanies(companies, "brk-a").map((one) => one.cik)).toEqual(["1067983"]);
    expect(matchCompanies(companies, "Berkshire  Hathaway").map((one) => one.cik)).toEqual(["1067983"]);
    expect(matchCompanies(companies, "apple berkshire")).toEqual([]);
  });
});

const fact = (over: Record<string, unknown>) => ({ fy: 2026, fp: "FY", form: "10-K", accn: "0000320193-26-000026", filed: "2026-11-03", ...over });

const FACTS = {
  cik: 320193,
  entityName: "Apple Inc.",
  facts: {
    "us-gaap": {
      Revenues: {
        label: "Revenues",
        units: { USD: [fact({ start: "2017-10-01", end: "2018-09-29", val: 265595000000, filed: "2018-11-05", fy: 2018 })] },
      },
      RevenueFromContractWithCustomerExcludingAssessedTax: {
        label: "Revenue from Contract with Customer",
        units: {
          USD: [
            fact({ start: "2017-10-01", end: "2018-09-29", val: 1, filed: "2019-11-01" }),
            fact({ start: "2025-09-28", end: "2026-09-26", val: 478834000000 }),
            fact({ start: "2026-06-28", end: "2026-09-26", val: 102000000000 }),
            fact({ start: "2024-09-29", end: "2025-09-27", val: 416000000000, filed: "2025-10-31", form: "10-K" }),
            fact({ start: "2024-09-29", end: "2025-09-27", val: 416161000000, filed: "2026-11-03" }),
            fact({ start: "2025-09-28", end: "2026-09-26", val: 5, form: "10-Q", fp: "FY", filed: "2026-12-01" }),
            fact({ start: "2025-09-28", end: "2026-09-26", val: 6, form: "10-K", fp: "Q4", filed: "2026-12-01" }),
          ],
        },
      },
      Assets: { label: "Assets", units: { USD: [fact({ end: "2026-09-26", val: 404548000000 })] } },
      EarningsPerShareDiluted: { label: "EPS diluted", units: { "USD/shares": [fact({ start: "2025-09-28", end: "2026-09-26", val: 8.98 })] } },
      Broken: "junk",
    },
    dei: { EntityCommonStockSharesOutstanding: { label: "Shares", units: { shares: [fact({ end: "2026-10-17", val: 14700000000 })] } } },
  },
};

describe("parseCompanyFacts", () => {
  const parsed = parseCompanyFacts(FACTS);

  it("keeps only whole-year values and balances from annual reports, the last one filed for each period", () => {
    if (!parsed) throw new Error("no facts");
    expect(parsed.cik).toBe("320193");
    expect(parsed.name).toBe("Apple Inc.");
    expect(parsed.facts.map((one) => [one.concept, one.end, one.value])).toEqual([
      ["EntityCommonStockSharesOutstanding", "2026-10-17", "14700000000"],
      ["Assets", "2026-09-26", "404548000000"],
      ["EarningsPerShareDiluted", "2026-09-26", "8.98"],
      ["RevenueFromContractWithCustomerExcludingAssessedTax", "2018-09-29", "1"],
      ["RevenueFromContractWithCustomerExcludingAssessedTax", "2025-09-27", "416161000000"],
      ["RevenueFromContractWithCustomerExcludingAssessedTax", "2026-09-26", "478834000000"],
      ["Revenues", "2018-09-29", "265595000000"],
    ]);
  });

  it("is null for an answer without facts", () => {
    expect(parseCompanyFacts({ cik: 1 })).toBeNull();
    expect(parseCompanyFacts("x")).toBeNull();
  });

  it("gives key figures by fiscal year end, trying each metric's tags in order", () => {
    if (!parsed) throw new Error("no facts");
    expect(keyFigureRows(parsed.facts)).toEqual([
      ["Revenue", "2018-09-29", "265595000000", "USD", "us-gaap:Revenues", "10-K", "2018-11-05"],
      ["Revenue", "2025-09-27", "416161000000", "USD", "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax", "10-K", "2026-11-03"],
      ["Revenue", "2026-09-26", "478834000000", "USD", "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax", "10-K", "2026-11-03"],
      ["Total assets", "2026-09-26", "404548000000", "USD", "us-gaap:Assets", "10-K", "2026-11-03"],
      ["Diluted EPS", "2026-09-26", "8.98", "USD/shares", "us-gaap:EarningsPerShareDiluted", "10-K", "2026-11-03"],
    ]);
  });

  it("keeps only the years asked for, by fiscal year end, and writes every fact as a row", () => {
    if (!parsed) throw new Error("no facts");
    const kept = inYears(parsed.facts, [2025, 2025]);
    expect(kept.map((one) => one.end)).toEqual(["2025-09-27"]);
    expect(inYears(parsed.facts, null)).toHaveLength(7);
    expect(factRows(kept)).toEqual([
      [
        "us-gaap",
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenue from Contract with Customer",
        "USD",
        "2024-09-29",
        "2025-09-27",
        "416161000000",
        "10-K",
        "2026-11-03",
        "0000320193-26-000026",
      ],
    ]);
  });
});
