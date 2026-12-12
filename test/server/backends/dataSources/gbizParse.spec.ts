// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  GBIZ_LISTS,
  cell,
  financeRows,
  hojinOf,
  listHeader,
  listRows,
  overviewRows,
  parseCompanies,
  parseGbizQuery,
  recordOf,
  refusalOf,
  shareholderRows,
} from "../../../../server/backends/dataSources/gbizParse";

describe("parseGbizQuery", () => {
  it("reads 13 digits, even full-width, as a corporate number", () => {
    expect(parseGbizQuery("1180301018771")).toEqual({ corporate_number: "1180301018771" });
    expect(parseGbizQuery(" １１８０３０１０１８７７１ ")).toEqual({ corporate_number: "1180301018771" });
  });

  it("reads anything else as part of a name", () => {
    expect(parseGbizQuery("トヨタ自動車")).toEqual({ name: "トヨタ自動車" });
    expect(parseGbizQuery("118030101877")).toEqual({ name: "118030101877" });
    expect(parseGbizQuery("11803010187712")).toEqual({ name: "11803010187712" });
  });

  it("refuses nothing, and a query too long to be a name", () => {
    expect(parseGbizQuery("  ")).toBeNull();
    expect(parseGbizQuery("あ".repeat(101))).toBeNull();
  });
});

describe("cell", () => {
  it.each([
    ["text", " a ", "a"],
    ["a number", 1200, "1200"],
    ["zero", 0, "0"],
    ["a boolean", false, "false"],
    ["a list", ["製造業", "", "卸売業"], "製造業; 卸売業"],
    ["a record", { code: "A01", name: "x" }, "A01 x"],
    ["a list of records", [{ code: "A01" }, { code: "B02" }], "A01; B02"],
    ["null", null, ""],
    ["undefined", undefined, ""],
  ])("writes %s as one cell", (_, value, expected) => {
    expect(cell(value)).toBe(expected);
  });
});

describe("refusalOf", () => {
  it("is null for a 200 without errors", () => {
    expect(refusalOf({ id: "x", message: "", "hojin-infos": [] }, 200)).toBeNull();
    expect(refusalOf({}, 200)).toBeNull();
  });

  it("names the status, the message and each error", () => {
    expect(refusalOf({ message: "Bad Request", errors: [{ item: "name", message: "必須項目です" }, { message: "x" }] }, 400)).toBe(
      "gBizINFO refused the request (status 400): Bad Request; name: 必須項目です; x",
    );
    expect(refusalOf({ id: null, message: "500 - Internal Server Error.", errors: [] }, 500)).toBe(
      "gBizINFO refused the request (status 500): 500 - Internal Server Error.",
    );
  });

  it("treats errors in a 200 as a refusal, and says so even with nothing to quote", () => {
    expect(refusalOf({ errors: [{ item: "limit", message: "範囲外" }] }, 200)).toBe("gBizINFO refused the request (status 200): limit: 範囲外");
    expect(refusalOf("not json", 404)).toBe("gBizINFO refused the request (status 404)");
  });
});

describe("parseCompanies", () => {
  it("lists each company with a corporate number, dropping malformed entries", () => {
    const answer = {
      "hojin-infos": [
        { corporate_number: "1180301018771", name: "トヨタ自動車株式会社", location: "愛知県豊田市トヨタ町1番地", status: "-", update_date: "2026-11-01" },
        { corporate_number: "123", name: "bad" },
        "junk",
        { corporate_number: "9010001034938", name: "トヨタ" },
      ],
    };
    expect(parseCompanies(answer)).toEqual([
      { corporateNumber: "1180301018771", name: "トヨタ自動車株式会社", location: "愛知県豊田市トヨタ町1番地", status: "-", updateDate: "2026-11-01" },
      { corporateNumber: "9010001034938", name: "トヨタ", location: "", status: "", updateDate: "" },
    ]);
  });

  it("is empty when the answer holds none", () => {
    expect(parseCompanies({})).toEqual([]);
    expect(parseCompanies({ "hojin-infos": null })).toEqual([]);
  });
});

describe("hojinOf and recordOf", () => {
  it("take the first company of a per-company answer", () => {
    expect(hojinOf({ "hojin-infos": [{ name: "A" }, { name: "B" }] })).toEqual({ name: "A" });
    expect(hojinOf({ "hojin-infos": [] })).toBeNull();
    expect(recordOf({ "hojin-infos": [{ name: "A" }] }, 200)).toEqual({ ok: true, value: { name: "A" } });
    expect(recordOf({ "hojin-infos": [] }, 200)).toEqual({ ok: true, value: null });
  });

  it("pass a refusal on", () => {
    expect(recordOf({ message: "Not Found" }, 404)).toEqual({ ok: false, error: "gBizINFO refused the request (status 404): Not Found" });
  });
});

const BASIC = {
  corporate_number: "1180301018771",
  name: "トヨタ自動車株式会社",
  location: "愛知県豊田市トヨタ町1番地",
  capital_stock: 635401000000,
  employee_number: 70056,
  industry: ["製造業"],
  business_summary: "",
  status: null,
};

describe("overviewRows", () => {
  it("lists the basic facts present, then the workplace figures", () => {
    const workplace = {
      workplace_info: {
        base_infos: { average_age: 40.5, month_average_predetermined_overtime_hours: 20 },
        women_activity_infos: { female_workers_proportion: 12.3 },
        compatibility_of_childcare_and_work: { paternity_leave_acquisition_num: 0 },
      },
    };
    expect(overviewRows(BASIC, workplace)).toEqual([
      ["基本情報", "法人番号", "1180301018771"],
      ["基本情報", "法人名", "トヨタ自動車株式会社"],
      ["基本情報", "本社所在地", "愛知県豊田市トヨタ町1番地"],
      ["基本情報", "資本金", "635401000000"],
      ["基本情報", "従業員数", "70056"],
      ["基本情報", "業種", "製造業"],
      ["職場情報", "従業員の平均年齢", "40.5"],
      ["職場情報", "月平均所定外労働時間", "20"],
      ["職場情報", "労働者に占める女性労働者の割合", "12.3"],
      ["職場情報", "育児休業取得者数（男性）", "0"],
    ]);
  });

  it("has only the basic facts when there are no workplace figures", () => {
    expect(overviewRows(BASIC, null)).toHaveLength(6);
    expect(overviewRows(BASIC, { workplace_info: "x" })).toHaveLength(6);
  });
});

const FINANCE = {
  finance: {
    accounting_standards: "IFRS",
    management_index: [
      {
        period: "第121期",
        net_sales_summary_of_business_results: 45095325000000,
        net_sales_summary_of_business_results_unit_ref: "円",
        number_of_employees: 380793,
        number_of_employees_unit_ref: "人",
      },
      { period: "第120期", net_sales_summary_of_business_results: 37154298000000, net_sales_summary_of_business_results_unit_ref: "円" },
      "junk",
    ],
    major_shareholders: [
      { name_major_shareholders: "日本マスタートラスト信託銀行株式会社（信託口）", shareholding_ratio: 15.6 },
      { name_major_shareholders: "株式会社豊田自動織機" },
    ],
  },
};

describe("financeRows and shareholderRows", () => {
  it("give one row per period and figure, with its unit", () => {
    expect(financeRows(FINANCE)).toEqual([
      ["第121期", "売上高", "45095325000000", "円"],
      ["第121期", "従業員数", "380793", "人"],
      ["第120期", "売上高", "37154298000000", "円"],
    ]);
  });

  it("give one row per major shareholder", () => {
    expect(shareholderRows(FINANCE)).toEqual([
      ["日本マスタートラスト信託銀行株式会社（信託口）", "15.6"],
      ["株式会社豊田自動織機", ""],
    ]);
  });

  it("are empty without finance", () => {
    expect(financeRows(null)).toEqual([]);
    expect(financeRows({ finance: { management_index: "x" } })).toEqual([]);
    expect(shareholderRows({})).toEqual([]);
  });
});

describe("the lists", () => {
  const subsidy = GBIZ_LISTS.find((list) => list.key === "subsidy");

  it("cover the five list parts of a record", () => {
    expect(GBIZ_LISTS.map((list) => list.key)).toEqual(["subsidy", "procurement", "patent", "certification", "commendation"]);
  });

  it("give one row per entry, its source last", () => {
    if (!subsidy) throw new Error("no subsidy list");
    expect(listHeader(subsidy)).toEqual(["補助金等", "金額", "認定日", "府省", "対象", "出典元"]);
    const record = {
      subsidy: [
        {
          title: "ものづくり補助金",
          amount: "10000000",
          date_of_approval: "2024-03-01",
          government_departments: "経済産業省",
          "meta-data": { source: "jGrants" },
        },
        { title: "x" },
        "junk",
      ],
    };
    expect(listRows(subsidy, record)).toEqual([
      ["ものづくり補助金", "10000000", "2024-03-01", "経済産業省", "", "jGrants"],
      ["x", "", "", "", "", ""],
    ]);
  });

  it("are empty without entries", () => {
    if (!subsidy) throw new Error("no subsidy list");
    expect(listRows(subsidy, null)).toEqual([]);
    expect(listRows(subsidy, { subsidy: "x" })).toEqual([]);
  });
});
