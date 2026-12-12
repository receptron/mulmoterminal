// @vitest-environment node
import { describe, it, expect } from "vitest";
import { companiesMessage, secDataset, secSource } from "../../../../server/backends/dataSources/secSource";
import { SEC_CREDIT, type SecFact } from "../../../../server/backends/dataSources/secParse";

const company = (n: number) => ({ cik: String(n), tickers: n === 1 ? ["AAA", "AAB"] : [], name: `Company ${n}` });

describe("companiesMessage", () => {
  it("says how to look again when nothing fits", () => {
    expect(companiesMessage([], "zzz")).toContain('No company in SEC EDGAR\'s list fits "zzz"');
  });

  it("lists the companies with their tickers, and cuts the list at twenty", () => {
    const lines = companiesMessage([company(1), company(2)], "co").split("\n");
    expect(lines.slice(1)).toEqual(["1 | AAA/AAB | Company 1", "2 | - | Company 2"]);
    const many = companiesMessage(
      Array.from({ length: 25 }, (_, n) => company(n + 1)),
      "co",
    );
    expect(many).toContain("25 fit; the first 20 are listed");
    expect(many.split("\n")).toHaveLength(21);
  });
});

const fact = (concept: string, end: string, value: string): SecFact => ({
  taxonomy: "us-gaap",
  concept,
  label: concept,
  unit: "USD",
  start: "",
  end,
  value,
  form: "10-K",
  filed: "2026-11-03",
  accession: "a",
});

describe("secDataset", () => {
  const facts = { cik: "320193", name: "Apple Inc.", facts: [fact("Assets", "2024-09-28", "1"), fact("Assets", "2026-09-26", "2")] };
  const at = new Date("2026-12-12T00:00:00Z");

  it("saves the key figures first and every annual item beside them, with the credit", () => {
    const dataset = secDataset(facts, null);
    expect(dataset.tables.map((table) => [table.suffix, table.rows.length])).toEqual([
      ["", 2],
      ["facts", 2],
    ]);
    const said = dataset.describe(at).join("\n");
    expect(said).toContain("Apple Inc. (CIK 320193) from SEC EDGAR's XBRL company facts");
    expect(said).toContain(`Credit to show with the data: ${SEC_CREDIT}`);
    expect(said).not.toContain("were kept");
  });

  it("keeps only the fiscal years asked for, in both tables", () => {
    const dataset = secDataset(facts, [2026, 2026]);
    expect(dataset.tables.map((table) => table.rows.length)).toEqual([1, 1]);
    expect(dataset.describe(at).join("\n")).toContain("Only fiscal years ending in 2026 were kept.");
  });
});

describe("secSource", () => {
  it("refuses an empty search and an id that is not a CIK without asking SEC", async () => {
    expect(await secSource.search("jane@example.com", " ", undefined)).toEqual({ ok: false, error: "search needs a company's name, its ticker or its CIK" });
    expect(await secSource.fetchDataset("jane@example.com", "AAPL")).toEqual({ ok: false, error: "AAPL is not a CIK (up to 10 digits)" });
  });
});
