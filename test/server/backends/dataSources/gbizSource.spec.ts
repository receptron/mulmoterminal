// @vitest-environment node
import { describe, it, expect } from "vitest";
import { companiesMessage, gbizDataset, gbizSource, gbizTables } from "../../../../server/backends/dataSources/gbizSource";
import type { GbizRecord } from "../../../../server/backends/dataSources/gbizClient";

const company = (n: number) => ({ corporateNumber: String(1000000000000 + n), name: `会社${n}`, location: "", status: "", updateDate: "" });

describe("companiesMessage", () => {
  it("says how to look again when nothing fits", () => {
    expect(companiesMessage([], "zzz")).toContain('No company in gBizINFO fits "zzz"');
  });

  it("lists every company, one per line, and asks the agent to let the user choose", () => {
    const lines = companiesMessage([company(1), company(2)], "会社").split("\n");
    expect(lines[0]).toContain("ask which one");
    expect(lines.slice(1)).toEqual(["1000000000001 | 会社1 | - | - | updated ?", "1000000000002 | 会社2 | - | - | updated ?"]);
  });

  it("says when the list was cut at the limit", () => {
    const thirty = Array.from({ length: 30 }, (_, n) => company(n));
    expect(companiesMessage(thirty, "会社")).toContain("The first 30 are listed");
    expect(companiesMessage(thirty.slice(1), "会社")).not.toContain("The first 30 are listed");
  });
});

const record = (over: Partial<GbizRecord> = {}): GbizRecord => ({
  basic: { corporate_number: "1180301018771", name: "トヨタ自動車株式会社" },
  finance: null,
  workplace: null,
  lists: new Map(),
  unread: [],
  ...over,
});

describe("gbizTables", () => {
  it("always keeps the overview first and drops the empty parts", () => {
    const tables = gbizTables(record());
    expect(tables.map((table) => table.suffix)).toEqual([""]);
    expect(tables[0]?.rows).toEqual([
      ["基本情報", "法人番号", "1180301018771"],
      ["基本情報", "法人名", "トヨタ自動車株式会社"],
    ]);
  });

  it("adds a table for each part that holds something, in a fixed order", () => {
    const tables = gbizTables(
      record({
        finance: { finance: { management_index: [{ period: "第1期", number_of_employees: 3 }], major_shareholders: [{ name_major_shareholders: "A" }] } },
        lists: new Map([
          ["patent", { patent: [{ title: "x" }] }],
          ["subsidy", { subsidy: [{ title: "y" }] }],
          ["procurement", { procurement: [] }],
        ]),
      }),
    );
    expect(tables.map((table) => table.suffix)).toEqual(["", "finance", "shareholders", "subsidy", "patent"]);
    expect(tables.every((table) => table.rows.every((row) => row.length === table.header.length))).toBe(true);
  });
});

describe("gbizDataset", () => {
  const fetchedAt = new Date("2026-12-12T00:00:00Z");

  it("names the company, the time and the credit", () => {
    const said = gbizDataset(record()).describe(fetchedAt).join("\n");
    expect(said).toContain("トヨタ自動車株式会社 (corporate number 1180301018771) from gBizINFO, fetched 2026-12-12T00:00:00.000Z.");
    expect(said).toContain("『Gビズインフォ』（経済産業省）（https://info.gbiz.go.jp/）を加工して作成");
    expect(said).not.toContain("could not be read");
  });

  it("says which parts are missing", () => {
    const said = gbizDataset(record({ unread: ["patent: refused"] }))
      .describe(fetchedAt)
      .join("\n");
    expect(said).toContain("Some parts could not be read and are missing: patent: refused");
  });
});

describe("gbizSource", () => {
  it("refuses an empty search and a fetch id that is not a corporate number, without asking the API", async () => {
    expect(await gbizSource.search("k", " ", undefined)).toEqual({
      ok: false,
      error: "search needs part of a company's name or its 13-digit corporate number",
    });
    expect(await gbizSource.fetchDataset("k", "123")).toEqual({ ok: false, error: "123 is not a 13-digit corporate number" });
  });
});
