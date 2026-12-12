// The National Tax Agency's corporate-number Web-API (Ver.4.0) as importData uses it, pure: the
// requests, and the CSV it answers with (type=02). Column order and codes are the resource
// definition's (リソース定義書, items 7-36); the first line is a header of counts, not column names.
import { parseDelimited } from "../../../common/delimited.js";
import { CORPORATE_NUMBER_RE } from "./gbizParse.js";

export const HOUJIN_API = "https://api.houjin-bangou.nta.go.jp/4";
export const HOUJIN_CREDIT =
  "このサービスは、国税庁法人番号システムのWeb-API機能を利用して取得した情報をもとに作成しているが、サービスの内容は国税庁によって保証されたものではない";
export const MAX_FETCH_NUMBERS = 10;
export const MAX_CANDIDATES = 30;
const MAX_NAME_CHARS = 150;
const CSV_UNICODE = "02";
const PARTIAL_MATCH = "2";
const FUZZY = "1";
const CHECK_DIGIT_MOD = 9;

/** A corporate number whose first digit is the check digit its other twelve give. */
export function isCorporateNumber(text: string): boolean {
  if (!CORPORATE_NUMBER_RE.test(text)) return false;
  const [check = 0, ...body] = [...text].map(Number);
  const weighted = body.toReversed().reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 1 : 2), 0);
  return check === CHECK_DIGIT_MOD - (weighted % CHECK_DIGIT_MOD);
}

/** One to ten corporate numbers, comma-separated, each checked and none repeated; null otherwise. */
export function parseCorporateNumbers(text: string): string[] | null {
  const numbers = text.split(",").map((part) => part.trim());
  if (numbers.length > MAX_FETCH_NUMBERS || new Set(numbers).size !== numbers.length) return null;
  return numbers.every(isCorporateNumber) ? numbers : null;
}

const FULLWIDTH_OFFSET = 0xfee0;
const IDEOGRAPHIC_SPACE = "\u3000";

/** The name as the API's fuzzy search wants it: full-width, with half-width katakana widened by NFKC first. */
export function fullWidthName(text: string): string {
  return [...text.normalize("NFKC").trim()]
    .map((char) => {
      if (char === " ") return IDEOGRAPHIC_SPACE;
      const code = char.charCodeAt(0);
      return code >= 0x21 && code <= 0x7e ? String.fromCharCode(code + FULLWIDTH_OFFSET) : char;
    })
    .join("");
}

/** A name the API accepts, or null: something left after trimming, within its 150 characters. */
export function parseHoujinName(text: string): string | null {
  const name = fullWidthName(text);
  return name !== "" && [...name].length <= MAX_NAME_CHARS ? name : null;
}

export function numberUrl(key: string, numbers: string[], history: boolean): string {
  const query = new URLSearchParams({ id: key, number: numbers.join(","), type: CSV_UNICODE, history: history ? "1" : "0" });
  return `${HOUJIN_API}/num?${query.toString()}`;
}

export function nameUrl(key: string, name: string): string {
  const query = new URLSearchParams({ id: key, name, type: CSV_UNICODE, mode: PARTIAL_MATCH, target: FUZZY });
  return `${HOUJIN_API}/name?${query.toString()}`;
}

const COLUMNS = [
  "sequenceNumber",
  "corporateNumber",
  "process",
  "correct",
  "updateDate",
  "changeDate",
  "name",
  "nameImageId",
  "kind",
  "prefectureName",
  "cityName",
  "streetNumber",
  "addressImageId",
  "prefectureCode",
  "cityCode",
  "postCode",
  "addressOutside",
  "addressOutsideImageId",
  "closeDate",
  "closeCause",
  "successorCorporateNumber",
  "changeCause",
  "assignmentDate",
  "latest",
  "enName",
  "enPrefectureName",
  "enCityName",
  "enAddressOutside",
  "furigana",
  "hihyoji",
] as const;

type Column = (typeof COLUMNS)[number];
/** One row of the answer, read by column name through `at`. */
export type HoujinRecord = readonly string[];

export const at = (record: HoujinRecord, column: Column): string => (record[COLUMNS.indexOf(column)] ?? "").trim();

export interface HoujinAnswer {
  /** 最終更新年月日. */
  lastUpdate: string;
  total: number;
  divideNumber: number;
  divideSize: number;
  records: HoujinRecord[];
}

const count = (text: string | undefined): number => {
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 ? value : 0;
};

/** The answer's CSV: its header of counts and one record per row, or null when it is not one. */
export function parseHoujinCsv(text: string): HoujinAnswer | null {
  const [header, ...rows] = parseDelimited(text, ",").filter((row) => row.some((cell) => cell.trim() !== ""));
  if (!header || header.length !== 4 || !/^\d{4}-\d{2}-\d{2}$/.test(header[0]?.trim() ?? "")) return null;
  const [lastUpdate = "", total, divideNumber, divideSize] = header.map((cell) => cell.trim());
  return { lastUpdate, total: count(total), divideNumber: count(divideNumber), divideSize: count(divideSize), records: rows };
}

/** A 400's body: "error code,message". */
export function refusalOf(text: string): string {
  const [first = []] = parseDelimited(text.trim(), ",");
  const [code = "", ...message] = first.map((cell) => cell.trim());
  return /^\d{3}$/.test(code) ? `${message.join(",")} (error ${code})` : "";
}

const PROCESS: Readonly<Record<string, string>> = {
  "01": "新規",
  "11": "商号又は名称の変更",
  "12": "国内所在地の変更",
  "13": "国外所在地の変更",
  "21": "登記記録の閉鎖等",
  "22": "登記記録の復活等",
  "71": "吸収合併",
  "72": "吸収合併無効",
  "81": "商号の登記の抹消",
  "99": "削除",
};

const KIND: Readonly<Record<string, string>> = {
  "101": "国の機関",
  "201": "地方公共団体",
  "301": "株式会社",
  "302": "有限会社",
  "303": "合名会社",
  "304": "合資会社",
  "305": "合同会社",
  "399": "その他の設立登記法人",
  "401": "外国会社等",
  "499": "その他",
};

const CLOSE_CAUSE: Readonly<Record<string, string>> = {
  "01": "清算の結了等",
  "11": "合併による解散等",
  "21": "登記官による閉鎖",
  "31": "その他の清算の結了等",
};

/** A code's name, or the code itself when the table does not know it. */
const named = (table: Readonly<Record<string, string>>, code: string): string => table[code] ?? code;

export const kindName = (code: string): string => named(KIND, code);

export const addressOf = (record: HoujinRecord): string =>
  [at(record, "prefectureName"), at(record, "cityName"), at(record, "streetNumber")].join("") || at(record, "addressOutside");

const enAddressOf = (record: HoujinRecord): string =>
  [at(record, "enCityName"), at(record, "enPrefectureName")].filter((part) => part !== "").join(", ") || at(record, "enAddressOutside");

const closeCauseName = (record: HoujinRecord): string => (at(record, "closeCause") === "" ? "" : named(CLOSE_CAUSE, at(record, "closeCause")));

/** When and why its registration closed, or "" for a corporation still registered. */
export const closedText = (record: HoujinRecord): string => [at(record, "closeDate"), closeCauseName(record)].filter((part) => part !== "").join(" ");

export const HOUJIN_TABLE_HEADER = [
  "法人番号",
  "最新",
  "処理区分",
  "変更年月日",
  "商号又は名称",
  "フリガナ",
  "法人種別",
  "郵便番号",
  "所在地",
  "都道府県コード",
  "市区町村コード",
  "登記記録の閉鎖等年月日",
  "閉鎖の事由",
  "承継先法人番号",
  "変更事由の詳細",
  "法人番号指定年月日",
  "訂正",
  "更新年月日",
  "商号又は名称（英語表記）",
  "所在地（英語表記）",
  "検索対象除外",
];

const yesNo = (flag: string, yes: string): string => (flag === "1" ? yes : "");

export const houjinRows = (records: HoujinRecord[]): string[][] =>
  records.map((record) => [
    at(record, "corporateNumber"),
    at(record, "latest") === "0" ? "過去" : "最新",
    named(PROCESS, at(record, "process")),
    at(record, "changeDate"),
    at(record, "name"),
    at(record, "furigana"),
    kindName(at(record, "kind")),
    at(record, "postCode"),
    addressOf(record),
    at(record, "prefectureCode"),
    at(record, "cityCode"),
    at(record, "closeDate"),
    closeCauseName(record),
    at(record, "successorCorporateNumber"),
    at(record, "changeCause"),
    at(record, "assignmentDate"),
    yesNo(at(record, "correct"), "訂正"),
    at(record, "updateDate"),
    at(record, "enName"),
    enAddressOf(record),
    yesNo(at(record, "hihyoji"), "除外"),
  ]);
