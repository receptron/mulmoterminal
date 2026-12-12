// @vitest-environment node
import { describe, it, expect } from "vitest";
import { findCompanies, normalizeName, parseCodeList, parseMonthDay, type EdinetCompany } from "../../../../server/backends/dataSources/edinetCodes";

const HEADER =
  "ＥＤＩＮＥＴコード,提出者種別,上場区分,連結の有無,資本金,決算日,提出者名,提出者名（英字）,提出者名（ヨミ）,所在地,提出者業種,証券コード,提出者法人番号";
const row = (...[code, listed, yearEnd, name, en, kana, sec, filerType = "内国法人・組合"]: string[]) =>
  [code, filerType, listed, "有", "1", yearEnd, name, en, kana, "東京都", "輸送用機器", sec, "1"].map((cell) => `"${cell ?? ""}"`).join(",");
const LIST = [
  "ダウンロード実行日,2026年12月12日現在,件数,4件",
  HEADER,
  row("E02144", "上場", "3月31日", "トヨタ自動車株式会社", "TOYOTA MOTOR CORPORATION", "トヨタジドウシャカブシキガイシャ", "72030"),
  row("E00540", "上場", "3月31日", "トヨタ紡織株式会社", "TOYOTA BOSHOKU CORPORATION", "トヨタボウショクカブシキガイシャ", "31160"),
  row("E99999", "非上場", "", "トヨタ", "", "トヨタ", ""),
  row("E00342", "上場", "2月末日", "エスフーズ株式会社", "s foods inc.", "エスフーズカブシキガイシャ", "22920"),
  row("not-a-code", "上場", "3月31日", "壊れた行", "", "", ""),
  row("E08920", "非上場", "", "森　豊隆", "", "モリトヨタカ", "", "個人（組合発行者を除く）"),
  row("E77777", "非上場", "", "トヨタ投資組合", "", "トヨタトウシ", "", "内国法人・組合（有価証券報告書等の提出義務者以外）"),
  row("E05904", "非上場", "3月31日", "トヨタ　モーター　クレジット　コーポレーション", "", "", "", "外国法人・組合"),
].join("\r\n");

describe("parseMonthDay", () => {
  it.each([
    ["3月31日", { month: 3, day: 31 }],
    ["12月1日", { month: 12, day: 1 }],
    [" 9月30日 ", { month: 9, day: 30 }],
    ["2月末日", { month: 2, day: 31 }],
  ])("reads %j", (text, expected) => expect(parseMonthDay(text)).toEqual(expected));

  it.each(["", "3月", "13月1日", "0月1日", "3月0日", "3月32日", "March 31", "末日"])("refuses %j", (text) => expect(parseMonthDay(text)).toBeNull());
});

const read = (text: string): EdinetCompany[] => {
  const parsed = parseCodeList(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

describe("parseCodeList", () => {
  const companies = read(LIST);

  it("reads every filer of annual reports, skipping the banner, broken rows, individuals and filers with no such duty", () => {
    expect(companies.map((company) => company.edinetCode)).toEqual(["E02144", "E00540", "E99999", "E00342", "E05904"]);
    expect(companies[0]).toEqual({
      edinetCode: "E02144",
      name: "トヨタ自動車株式会社",
      nameKana: "トヨタジドウシャカブシキガイシャ",
      nameEn: "TOYOTA MOTOR CORPORATION",
      secCode: "72030",
      listed: true,
      fiscalYearEnd: { month: 3, day: 31 },
    });
    expect(companies[2]).toMatchObject({ listed: false, fiscalYearEnd: null, secCode: "" });
    expect(companies[3]?.fiscalYearEnd).toEqual({ month: 2, day: 31 });
  });

  it("finds columns by their header, whatever their order, and ignores a byte order mark", () => {
    const [banner, header = "", ...rows] = LIST.split("\r\n");
    const swap = (line: string) => {
      const cells = line.split(",");
      [cells[0], cells[6]] = [cells[6] ?? "", cells[0] ?? ""];
      return cells.join(",");
    };
    const reordered = ["\uFEFF" + banner, swap(header), ...rows.map(swap)].join("\n");
    expect(read(reordered).map((company) => company.name)).toEqual(companies.map((company) => company.name));
  });

  it("refuses a list missing a column, or naming no filer of annual reports", () => {
    expect(parseCodeList("")).toEqual({ ok: false, error: expect.stringMatching(/^the list has no column ＥＤＩＮＥＴコード/) });
    expect(parseCodeList("banner\nnot a code list\nE02144")).toMatchObject({ ok: false, error: expect.stringContaining("提出者種別") });
    expect(parseCodeList(`banner\n${HEADER.replace("決算日", "決算")}`)).toEqual({ ok: false, error: "the list has no column 決算日" });
    expect(parseCodeList(`banner\n${HEADER}`)).toEqual({ ok: false, error: "the list names no filer of annual reports" });
  });
});

describe("normalizeName", () => {
  it.each([
    ["トヨタ自動車株式会社", "トヨタ自動車"],
    ["株式会社 セイヒョー", "セイヒョー"],
    ["ｿﾆｰｸﾞﾙｰﾌﾟ（株）", "ソニーグループ"],
    ["TOYOTA MOTOR CORPORATION", "toyotamotor"],
    ["s foods inc.", "sfoods"],
    ["ＡＢＣ・ホールディングス", "abcホールディングス"],
  ])("folds %j", (name, expected) => expect(normalizeName(name)).toBe(expected));
});

describe("findCompanies", () => {
  const companies = read(LIST);
  const codes = (found: EdinetCompany[]) => found.map((company) => company.edinetCode);

  it.each([
    ["E02144", ["E02144"]],
    ["7203", ["E02144"]],
    ["72030", ["E02144"]],
    ["E12345", []],
    ["9999", []],
    ["トヨタ自動車", ["E02144"]],
    ["toyota motor", ["E02144"]],
    ["ﾄﾖﾀｼﾞﾄﾞｳｼｬ", ["E02144"]],
    ["エスフーズ", ["E00342"]],
    ["株式会社", []],
    ["   ", []],
  ])("finds %j", (query, expected) => expect(codes(findCompanies(companies, query))).toEqual(expected));

  it("puts an exact name first, then listed companies", () => {
    expect(codes(findCompanies(companies, "トヨタ"))).toEqual(["E99999", "E02144", "E00540", "E05904"]);
    expect(codes(findCompanies(companies, "toyota"))).toEqual(["E02144", "E00540"]);
  });
});
