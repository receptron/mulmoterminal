// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  HOUJIN_TABLE_HEADER,
  at,
  closedText,
  fullWidthName,
  houjinRows,
  isCorporateNumber,
  nameUrl,
  numberUrl,
  parseCorporateNumbers,
  parseHoujinCsv,
  parseHoujinName,
  refusalOf,
} from "../../../../server/backends/dataSources/houjinParse";
import { ROW_CLOSED, ROW_CURRENT, ROW_PAST, answerCsv } from "./houjinFixtures";

describe("isCorporateNumber", () => {
  it.each(["5111101000006", "4111101000007", "8040001999013", "2100001010003", "2040001999902", "3040001999901"])("accepts the spec's %s", (number) => {
    expect(isCorporateNumber(number)).toBe(true);
  });

  it.each(["5111101000007", "6111101000006", "511110100000", "51111010000060", "511110100000x", ""])("refuses %j", (number) => {
    expect(isCorporateNumber(number)).toBe(false);
  });
});

// A number's check digit computed the other way round from isCorporateNumber: from the highest digit, weights 2,1,2,1…
function withCheckDigit(body: string): string {
  const digits = [...body].map(Number);
  const weighted = digits.reduce((sum, digit, index) => sum + digit * ((digits.length - index) % 2 === 1 ? 1 : 2), 0);
  return `${9 - (weighted % 9)}${body}`;
}

const distinct = (count: number): string[] => Array.from({ length: count }, (_, n) => withCheckDigit(String(100000000000 + n)));

describe("parseCorporateNumbers", () => {
  it("takes up to ten checked numbers, without repeats", () => {
    expect(parseCorporateNumbers(" 5111101000006, 8040001999013 ")).toEqual(["5111101000006", "8040001999013"]);
    expect(parseCorporateNumbers("5111101000006,5111101000006")).toBeNull();
    expect(parseCorporateNumbers("5111101000006,5111101000007")).toBeNull();
    expect(parseCorporateNumbers("")).toBeNull();
  });

  it("takes ten distinct numbers and refuses an eleventh", () => {
    expect(withCheckDigit("111101000006")).toBe("5111101000006");
    expect(parseCorporateNumbers(distinct(10).join(","))).toHaveLength(10);
    expect(parseCorporateNumbers(distinct(11).join(","))).toBeNull();
  });
});

describe("fullWidthName and parseHoujinName", () => {
  it("sends the name full-width, half-width katakana widened", () => {
    expect(fullWidthName(" NTT ﾃﾞｰﾀ 1 ")).toBe("ＮＴＴ\u3000データ\u3000１");
    expect(fullWidthName("トヨタ自動車")).toBe("トヨタ自動車");
  });

  it("refuses an empty name and one past 150 characters", () => {
    expect(parseHoujinName("  ")).toBeNull();
    expect(parseHoujinName("あ".repeat(151))).toBeNull();
    expect(parseHoujinName("あ".repeat(150))).toHaveLength(150);
  });
});

describe("urls", () => {
  it("asks for the Unicode CSV, partial and fuzzy for a name", () => {
    expect(nameUrl("KEY", "ＮＴＴ")).toBe(`https://api.houjin-bangou.nta.go.jp/4/name?id=KEY&name=${encodeURIComponent("ＮＴＴ")}&type=02&mode=2&target=1`);
    expect(numberUrl("KEY", ["5111101000006", "8040001999013"], true)).toBe(
      "https://api.houjin-bangou.nta.go.jp/4/num?id=KEY&number=5111101000006%2C8040001999013&type=02&history=1",
    );
    expect(numberUrl("KEY", ["5111101000006"], false)).toContain("&history=0");
  });
});

describe("parseHoujinCsv", () => {
  it("reads the header of counts and each record by column", () => {
    const answer = parseHoujinCsv(`\uFEFF${answerCsv([ROW_CURRENT, ROW_CLOSED], 2500, 2)}`);
    if (!answer) throw new Error("not parsed");
    expect([answer.lastUpdate, answer.total, answer.divideNumber, answer.divideSize]).toEqual(["2020-04-02", 2500, 1, 2]);
    const [current, closed] = answer.records;
    if (!current || !closed) throw new Error("records");
    expect(current).toHaveLength(30);
    expect([at(current, "corporateNumber"), at(current, "name"), at(current, "postCode"), at(current, "assignmentDate"), at(current, "latest")]).toEqual([
      "8040001999013",
      "株式会社商号変更後",
      "2600822",
      "2015-10-05",
      "1",
    ]);
    expect([at(closed, "closeDate"), at(closed, "successorCorporateNumber"), at(closed, "enCityName"), at(closed, "furigana"), at(closed, "hihyoji")]).toEqual([
      "2020-03-31",
      "8040001999013",
      "Chiyoda-ku, 3-1-1 Kasumigaseki",
      "ガッペイショウメツ",
      "1",
    ]);
    expect(closedText(closed)).toBe("2020-03-31 合併による解散等");
    expect(closedText(current)).toBe("");
  });

  it("is null for what is not its CSV", () => {
    expect(parseHoujinCsv("<html>404</html>")).toBeNull();
    expect(parseHoujinCsv("100,商号又は名称が指定されていません。")).toBeNull();
    expect(parseHoujinCsv("")).toBeNull();
  });

  it("reads an answer with no records", () => {
    expect(parseHoujinCsv(answerCsv([]))?.records).toEqual([]);
  });
});

describe("houjinRows", () => {
  it("names every code, and marks current, past, corrected and excluded records", () => {
    const answer = parseHoujinCsv(answerCsv([ROW_CURRENT, ROW_PAST, ROW_CLOSED]));
    if (!answer) throw new Error("not parsed");
    const rows = houjinRows(answer.records);
    expect(rows.every((row) => row.length === HOUJIN_TABLE_HEADER.length)).toBe(true);
    const pick = (row: string[] | undefined, ...columns: string[]) => columns.map((column) => row?.[HOUJIN_TABLE_HEADER.indexOf(column)]);
    expect(pick(rows[0], "最新", "処理区分", "法人種別", "所在地", "閉鎖の事由", "訂正", "検索対象除外")).toEqual([
      "最新",
      "商号又は名称の変更",
      "株式会社",
      "千葉県千葉市中央区蘇我５丁目９番１号",
      "",
      "",
      "",
    ]);
    expect(pick(rows[1], "最新", "処理区分")).toEqual(["過去", "新規"]);
    expect(pick(rows[2], "処理区分", "閉鎖の事由", "承継先法人番号", "訂正", "所在地（英語表記）", "検索対象除外")).toEqual([
      "登記記録の閉鎖等",
      "合併による解散等",
      "8040001999013",
      "訂正",
      "Chiyoda-ku, 3-1-1 Kasumigaseki, Tokyo",
      "除外",
    ]);
  });
});

describe("refusalOf", () => {
  it("reads the code and message of a 400", () => {
    expect(refusalOf("180,検索結果件数が多いため結果をお返しできません。条件を追加するか、又は条件を変更してください。\r\n")).toBe(
      "検索結果件数が多いため結果をお返しできません。条件を追加するか、又は条件を変更してください。 (error 180)",
    );
    expect(refusalOf("<html>")).toBe("");
  });
});
