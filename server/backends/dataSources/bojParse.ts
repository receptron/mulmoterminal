// The Bank of Japan Time-Series Data Search API (日本銀行時系列統計データ検索サイト), read without
// touching the network: which database a search names, which series its words fit, what an id
// names, and a data answer turned into one long table. The formats are those of the API user
// manual (2026-02-18) and of live answers.
import { isRecord } from "../../../common/isRecord.js";
import { parseDelimited } from "../../../common/delimited.js";
import type { Parsed } from "./parsed.js";

export const BOJ_API = "https://www.stat-search.boj.or.jp/api/v1";
/** The wording the API's terms of use ask for. */
export const BOJ_CREDIT =
  "このサービスは、日本銀行時系列統計データ検索サイトの API 機能を使用しています。サービスの内容は日本銀行によって保証されたものではありません。";
export const MAX_SERIES_SHOWN = 30;
export const MAX_FETCH_CODES = 20;
const SERIES_CODE_RE = /^[A-Z0-9_@%]{1,40}$/;
const YEAR_RE = /^\d{4}$/;

export interface BojDatabase {
  db: string;
  name: string;
}

/** The databases of the user manual's table "DB 名". */
export const BOJ_DATABASES: readonly BojDatabase[] = [
  { db: "IR01", name: "基準割引率および基準貸付利率（従来「公定歩合」として掲載されていたもの）の推移" },
  { db: "IR02", name: "預金種類別店頭表示金利の平均年利率等" },
  { db: "IR03", name: "定期預金の預入期間別平均金利" },
  { db: "IR04", name: "貸出約定平均金利" },
  { db: "FM01", name: "無担保コールＯ／Ｎ物レート（毎営業日）" },
  { db: "FM02", name: "短期金融市場金利" },
  { db: "FM03", name: "短期金融市場残高" },
  { db: "FM04", name: "コール市場残高" },
  { db: "FM05", name: "公社債発行・償還および現存額" },
  { db: "FM06", name: "公社債消化状況（利付国債）" },
  { db: "FM07", name: "（参考）国債窓口販売額・窓口販売率（2004年1月まで）" },
  { db: "FM08", name: "外国為替市況" },
  { db: "FM09", name: "実効為替レート" },
  { db: "PS01", name: "各種決済" },
  { db: "PS02", name: "フェイルの発生状況" },
  { db: "MD01", name: "マネタリーベース" },
  { db: "MD02", name: "マネーストック" },
  { db: "MD03", name: "マネタリーサーベイ" },
  { db: "MD04", name: "（参考）マネーサプライ（M2+CD）増減と信用面の対応" },
  { db: "MD05", name: "通貨流通高" },
  { db: "MD06", name: "日銀当座預金増減要因と金融調節（実績）" },
  { db: "MD07", name: "準備預金額" },
  { db: "MD08", name: "業態別の日銀当座預金残高" },
  { db: "MD09", name: "マネタリーベースと日本銀行の取引" },
  { db: "MD10", name: "預金者別預金" },
  { db: "MD11", name: "預金・現金・貸出金" },
  { db: "MD12", name: "都道府県別預金・現金・貸出金" },
  { db: "MD13", name: "貸出・預金動向" },
  { db: "MD14", name: "定期預金の残高および新規受入高" },
  { db: "LA01", name: "貸出先別貸出金" },
  { db: "LA02", name: "日本銀行貸出" },
  { db: "LA03", name: "その他貸出残高" },
  { db: "LA04", name: "コミットメントライン契約額、利用額" },
  { db: "LA05", name: "主要銀行貸出動向アンケート調査" },
  { db: "BS01", name: "日本銀行勘定" },
  { db: "BS02", name: "民間金融機関の資産・負債" },
  { db: "FF", name: "資金循環" },
  { db: "OB01", name: "日本銀行の対政府取引" },
  { db: "OB02", name: "日本銀行が受入れている担保の残高" },
  { db: "CO", name: "短観" },
  { db: "PR01", name: "企業物価指数" },
  { db: "PR02", name: "企業向けサービス価格指数" },
  { db: "PR03", name: "製造業部門別投入・産出物価指数" },
  { db: "PR04", name: "＜サテライト指数＞最終需要・中間需要物価指数" },
  { db: "PF01", name: "財政資金収支" },
  { db: "PF02", name: "政府債務" },
  { db: "BP01", name: "国際収支統計" },
  { db: "BIS", name: "BIS 国際資金取引統計および国際与信統計の日本分集計結果" },
  { db: "DER", name: "デリバティブ取引に関する定例市場報告" },
  { db: "OT", name: "その他" },
];

const databaseOf = (text: string): BojDatabase | undefined => BOJ_DATABASES.find((database) => database.db === text.toUpperCase());

/** Width and case folded and spaces dropped, so "ドル 円" finds "ドル・円" word by word. */
export const normalizeWords = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export interface BojQuery {
  database: BojDatabase | null;
  words: string[];
}

/** "FM08 ドル 円": the first word names the database when it is one; the rest narrow the series. */
export function parseBojQuery(query: string): BojQuery {
  const [first = "", ...rest] = query.normalize("NFKC").trim().split(/\s+/);
  const database = databaseOf(first) ?? null;
  const words = (database ? rest : [first, ...rest]).map(normalizeWords).filter((word) => word !== "");
  return { database, words };
}

/** The databases whose names hold any of the words; all of them when none does. */
export function databasesFor(words: string[]): readonly BojDatabase[] {
  const named = BOJ_DATABASES.filter((database) => words.some((word) => normalizeWords(database.name).includes(word)));
  return named.length > 0 ? named : BOJ_DATABASES;
}

export interface BojId {
  db: string;
  codes: string[];
}

/** "FM08'FXERD01,FXERD02": the Bank's own "time-series data code", with several series of one database. */
export function parseBojId(text: string): BojId | null {
  const [db = "", codeList = "", ...extra] = text.trim().toUpperCase().split("'");
  if (extra.length > 0 || !databaseOf(db)) return null;
  const codes = codeList.split(",").map((code) => code.trim());
  const valid = codes.every((code) => SERIES_CODE_RE.test(code)) && new Set(codes).size === codes.length;
  return valid && codes.length <= MAX_FETCH_CODES ? { db, codes } : null;
}

/** "2015" or "2015-2024", as [from, to]. */
export function parseYears(text: string): [number, number] | null {
  const parts = text.trim().split("-");
  if (parts.length > 2 || !parts.every((part) => YEAR_RE.test(part))) return null;
  const [from, to = from] = parts.map(Number);
  return from !== undefined && to !== undefined && from <= to ? [from, to] : null;
}

export interface BojSeries {
  code: string;
  name: string;
  unit: string;
  frequency: string;
  category: string;
  start: string;
  end: string;
  lastUpdate: string;
}

const METADATA_COLUMNS = {
  code: "SERIES_CODE",
  name: "NAME_OF_TIME_SERIES_J",
  unit: "UNIT_J",
  frequency: "FREQUENCY",
  category: "CATEGORY_J",
  start: "START_OF_THE_TIME_SERIES",
  end: "END_OF_THE_TIME_SERIES",
  lastUpdate: "LAST_UPDATE",
} as const;

type MetadataColumns = Record<keyof typeof METADATA_COLUMNS, number>;

export const seriesMatches = (series: BojSeries, words: string[]): boolean => {
  const haystack = normalizeWords(`${series.name} ${series.category}`);
  return words.every((word) => haystack.includes(word));
};

export interface MetadataMatches {
  matches: BojSeries[];
  total: number;
}

/** Reads getMetadata's CSV one line at a time: a preamble, the header, then one series (or one heading) per line. */
export class MetadataReader {
  private columns: MetadataColumns | null = null;
  private readonly matches: BojSeries[] = [];
  private total = 0;

  constructor(
    private readonly words: string[],
    private readonly limit = MAX_SERIES_SHOWN,
  ) {}

  line(text: string): void {
    const [cells] = parseDelimited(text, ",");
    if (!cells) return;
    if (!this.columns) {
      if (cells[0] === METADATA_COLUMNS.code) this.columns = this.columnsOf(cells);
      return;
    }
    const series = this.seriesOf(cells, this.columns);
    if (!series || !seriesMatches(series, this.words)) return;
    this.total += 1;
    if (this.matches.length < this.limit) this.matches.push(series);
  }

  result(): Parsed<MetadataMatches> {
    if (!this.columns) return { ok: false, error: "the list of series has no header the Bank's manual describes" };
    return { ok: true, value: { matches: this.matches, total: this.total } };
  }

  private columnsOf(header: string[]): MetadataColumns | null {
    const at = (column: string): number => header.indexOf(column);
    const columns: MetadataColumns = {
      code: at(METADATA_COLUMNS.code),
      name: at(METADATA_COLUMNS.name),
      unit: at(METADATA_COLUMNS.unit),
      frequency: at(METADATA_COLUMNS.frequency),
      category: at(METADATA_COLUMNS.category),
      start: at(METADATA_COLUMNS.start),
      end: at(METADATA_COLUMNS.end),
      lastUpdate: at(METADATA_COLUMNS.lastUpdate),
    };
    return Object.values(columns).every((index) => index >= 0) ? columns : null;
  }

  private seriesOf(cells: string[], columns: MetadataColumns): BojSeries | null {
    const at = (index: number): string => (cells[index] ?? "").trim();
    const code = at(columns.code);
    if (code === "") return null;
    return {
      code,
      name: at(columns.name),
      unit: at(columns.unit),
      frequency: at(columns.frequency),
      category: at(columns.category),
      start: at(columns.start),
      end: at(columns.end),
      lastUpdate: at(columns.lastUpdate),
    };
  }
}

/** A refusal in the Bank's JSON (STATUS other than 200), or null for a success. */
/** The Bank's refusal of codes of different frequencies in one request (期種が一致しません). */
export const MIXED_FREQUENCY_ID = "M181014E";

export const isMixedFrequencyRefusal = (answer: unknown): boolean => isRecord(answer) && answer.MESSAGEID === MIXED_FREQUENCY_ID;

export function refusalOf(answer: unknown): string | null {
  if (!isRecord(answer)) return "the Bank of Japan's answer was not understood";
  if (answer.STATUS === 200) return null;
  const status = typeof answer.STATUS === "number" || typeof answer.STATUS === "string" ? String(answer.STATUS) : "?";
  const message = typeof answer.MESSAGE === "string" ? answer.MESSAGE : "";
  return `the Bank of Japan refused the request (status ${status}): ${message}`;
}

export interface BojPoint {
  date: string;
  value: number | null;
}

export interface BojSeriesData {
  code: string;
  name: string;
  unit: string;
  frequency: string;
  lastUpdate: string;
  points: BojPoint[];
}

export interface BojData {
  series: BojSeriesData[];
  nextPosition: number | null;
}

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

function pointsOf(values: unknown): BojPoint[] {
  if (!isRecord(values) || !Array.isArray(values.SURVEY_DATES) || !Array.isArray(values.VALUES)) return [];
  const amounts: unknown[] = values.VALUES;
  return values.SURVEY_DATES.map((date: unknown, index) => {
    const value = amounts[index];
    return { date: text(date), value: typeof value === "number" && Number.isFinite(value) ? value : null };
  });
}

function seriesDataOf(entry: unknown): BojSeriesData | null {
  if (!isRecord(entry) || typeof entry.SERIES_CODE !== "string") return null;
  return {
    code: entry.SERIES_CODE,
    name: text(entry.NAME_OF_TIME_SERIES_J),
    unit: text(entry.UNIT_J),
    frequency: text(entry.FREQUENCY),
    lastUpdate: text(entry.LAST_UPDATE),
    points: pointsOf(entry.VALUES),
  };
}

export function parseBojData(answer: unknown): Parsed<BojData> {
  const refusal = refusalOf(answer);
  if (refusal !== null || !isRecord(answer)) return { ok: false, error: refusal ?? "the Bank of Japan's answer was not understood" };
  const entries: unknown[] = Array.isArray(answer.RESULTSET) ? answer.RESULTSET : [];
  const series = entries.map(seriesDataOf).filter((one): one is BojSeriesData => one !== null);
  const next = answer.NEXTPOSITION;
  return { ok: true, value: { series, nextPosition: typeof next === "number" && next > 0 ? next : null } };
}

const PERIOD_FORMATS: readonly { test: (frequency: string) => boolean; format: (date: string) => string }[] = [
  { test: (f) => f === "DAILY" || f.startsWith("WEEKLY"), format: (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` },
  { test: (f) => f === "MONTHLY", format: (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}` },
  { test: (f) => f === "QUARTERLY", format: (d) => `${d.slice(0, 4)}Q${Number(d.slice(4, 6))}` },
  { test: (f) => f === "SEMIANNUAL(SEP)", format: (d) => `FY${d.slice(0, 4)}H${Number(d.slice(4, 6))}` },
  { test: (f) => f === "SEMIANNUAL", format: (d) => `${d.slice(0, 4)}H${Number(d.slice(4, 6))}` },
  { test: (f) => f === "ANNUAL(MAR)", format: (d) => `FY${d.slice(0, 4)}` },
  { test: (f) => f === "ANNUAL", format: (d) => d.slice(0, 4) },
];

const PERIOD_LENGTH: Record<string, number> = { DAILY: 8, WEEKLY: 8, MONTHLY: 6, QUARTERLY: 6, SEMIANNUAL: 6, ANNUAL: 4 };

/** A period as a reader writes it (2026-11-02, 2026-11, 2026Q1, FY2025H1, FY2025); as given when its shape is unexpected. */
export function formatPeriod(frequency: string, date: string): string {
  const base = frequency.split("(")[0] ?? "";
  if (!/^\d+$/.test(date) || date.length !== PERIOD_LENGTH[base]) return date;
  return PERIOD_FORMATS.find((entry) => entry.test(frequency))?.format(date) ?? date;
}

export const BOJ_TABLE_HEADER = ["系列コード", "系列名", "単位", "時点", "値"];

/** One row per series and period, latest data as published; a missing value is a blank. */
export function bojRows(series: BojSeriesData[], years: [number, number] | null): string[][] {
  const inYears = (date: string): boolean => years === null || (Number(date.slice(0, 4)) >= years[0] && Number(date.slice(0, 4)) <= years[1]);
  return series.flatMap((one) =>
    one.points
      .filter((point) => inYears(point.date))
      .map((point) => [one.code, one.name, one.unit, formatPeriod(one.frequency, point.date), point.value === null ? "" : String(point.value)]),
  );
}
