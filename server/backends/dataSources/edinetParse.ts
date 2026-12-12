// EDINET API v2 (https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0110.html), read
// without touching the network: the request URLs, the documents list, which days to ask about, and
// the CSV converted from a filing's XBRL turned into a table of its key figures. EDINET answers a
// refusal with HTTP 200 and a JSON body, so the body decides success, never the status.
import { isRecord } from "../../../common/isRecord.js";
import { parseDelimited } from "../../../common/delimited.js";
import type { Parsed } from "./parsed.js";

const EDINET_API_BASE = "https://api.edinet-fsa.go.jp/api/v2";
export const EDINET_CODE_LIST_URL = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip";

/** The source and licence credit PDL 1.0 asks for, in its own example's form. */
export const EDINET_CREDIT =
  "出典：EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）、公共データ利用規約（第1.0版）（https://www.digital.go.jp/resources/open_data/public_data_license_v1.0）";
/** PDL 1.0 also asks that an edited table say it was edited, and by whom. */
export const editedNote = (docId: string): string =>
  `主要な経営指標の表は、EDINET閲覧（提出）サイトの書類 ${docId} の CSV から項目を抜き出して並べ替えたもの（MulmoTerminal で作成）。`;

/** docTypeCode of an annual securities report (有価証券報告書). */
export const ANNUAL_REPORT = "120";
const OK_STATUS = "200";
const NOT_WITHDRAWN = "0";
export const DOC_ID_RE = /^S[0-9A-Z]{7}$/;

export function edinetListUrl(key: string, date: string): string {
  return `${EDINET_API_BASE}/documents.json?${new URLSearchParams({ date, type: "2", "Subscription-Key": key })}`;
}

export function edinetDocumentUrl(key: string, docId: string): string {
  return `${EDINET_API_BASE}/documents/${docId}?${new URLSearchParams({ type: "5", "Subscription-Key": key })}`;
}

export interface EdinetDoc {
  docId: string;
  edinetCode: string;
  filerName: string;
  docTypeCode: string;
  docDescription: string;
  periodStart: string;
  periodEnd: string;
  submitDateTime: string;
  hasCsv: boolean;
  withdrawn: boolean;
}

const text = (record: Record<string, unknown>, key: string): string => {
  const value = record[key];
  return typeof value === "string" ? value : "";
};

/** A refusal: `{ StatusCode, message }` (a bad key, too many requests) or `metadata.status` not 200. */
export function refusalOf(answer: unknown): string | null {
  if (!isRecord(answer)) return "EDINET's answer was not understood";
  if ("StatusCode" in answer) {
    const status = typeof answer.StatusCode === "number" || typeof answer.StatusCode === "string" ? String(answer.StatusCode) : "?";
    return `EDINET refused the request (status ${status}): ${text(answer, "message")}`;
  }
  const metadata = isRecord(answer.metadata) ? answer.metadata : {};
  const status = text(metadata, "status");
  return status === OK_STATUS ? null : `EDINET refused the request (status ${status || "?"}): ${text(metadata, "message")}`;
}

const docOf = (record: Record<string, unknown>): EdinetDoc => ({
  docId: text(record, "docID"),
  edinetCode: text(record, "edinetCode"),
  filerName: text(record, "filerName"),
  docTypeCode: text(record, "docTypeCode"),
  docDescription: text(record, "docDescription"),
  periodStart: text(record, "periodStart"),
  periodEnd: text(record, "periodEnd"),
  submitDateTime: text(record, "submitDateTime"),
  hasCsv: text(record, "csvFlag") === "1",
  withdrawn: text(record, "withdrawalStatus") !== NOT_WITHDRAWN,
});

export function parseDocumentList(answer: unknown): Parsed<EdinetDoc[]> {
  const refusal = refusalOf(answer);
  if (refusal !== null) return { ok: false, error: refusal };
  const results = isRecord(answer) && Array.isArray(answer.results) ? answer.results : [];
  return { ok: true, value: results.filter(isRecord).map(docOf) };
}

export const isAnnualReportOf = (doc: EdinetDoc, edinetCode: string): boolean =>
  doc.edinetCode === edinetCode && doc.docTypeCode === ANNUAL_REPORT && !doc.withdrawn;

const DAY_MS = 24 * 60 * 60 * 1000;
/** An annual report is due three months after the year end; half a month more allows for the odd late one. */
const FILING_WINDOW_MONTHS = 3;
const FILING_GRACE_DAYS = 15;
const SATURDAY = 6;
const SUNDAY = 0;
/** EDINET serves a day's list for ten years. */
const LIST_YEARS_KEPT = 10;

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

/** A day of a month, a day past the month's length clamped to its last day; `monthIndex` may run past 11. */
const clampedDay = (year: number, monthIndex: number, day: number): Date => {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay)));
};

/** The year end in `year` (2月31日 and 2月末日 fall on February's last day). */
export const fiscalYearEndIn = (year: number, monthDay: { month: number; day: number }): Date => clampedDay(year, monthDay.month - 1, monthDay.day);

/** The weekdays an annual report for the year ending in `year` can be filed on, latest first, none
 *  after `today` and none older than EDINET keeps. Latest first because most reports come near the deadline. */
export function filingDays(year: number, monthDay: { month: number; day: number }, today: Date): string[] {
  const yearEnd = fiscalYearEndIn(year, monthDay);
  const deadline = clampedDay(yearEnd.getUTCFullYear(), yearEnd.getUTCMonth() + FILING_WINDOW_MONTHS, yearEnd.getUTCDate());
  const last = Math.min(deadline.getTime() + FILING_GRACE_DAYS * DAY_MS, Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const oldest = Date.UTC(today.getUTCFullYear() - LIST_YEARS_KEPT, today.getUTCMonth(), today.getUTCDate());
  const days: string[] = [];
  for (let at = last; at > yearEnd.getTime() && at >= oldest; at -= DAY_MS) {
    const weekday = new Date(at).getUTCDay();
    if (weekday !== SATURDAY && weekday !== SUNDAY) days.push(isoDate(new Date(at)));
  }
  return days;
}

/** The latest year whose year end has passed by `today`. */
export function latestEndedYear(monthDay: { month: number; day: number }, today: Date): number {
  const year = today.getUTCFullYear();
  return fiscalYearEndIn(year, monthDay).getTime() < today.getTime() ? year : year - 1;
}

const ELEMENT = 0;
const NAME = 1;
const RELATIVE_YEAR = 3;
const SCOPE = 4;
const UNIT = 7;
const VALUE = 8;

export interface XbrlCsv {
  header: string[];
  rows: string[][];
}

/** One converted CSV, already decoded from UTF-16: tab separated, every field quoted, header first. */
export function parseXbrlCsv(decoded: string): XbrlCsv {
  const [header = [], ...rows] = parseDelimited(decoded.replace(/^\uFEFF/, ""), "\t").filter((row) => row.some((cell) => cell !== ""));
  return { header, rows };
}

/** 当期 → 0, 前期 → 1, 3期前 → 3; 当期末 and 前期末 fall with their year. Anything else sorts after. */
export function yearRank(label: string): number {
  const year = label.replace(/末$/, "");
  if (year === "当期") return 0;
  if (year === "前期") return 1;
  const match = /^(\d+)期前$/.exec(year);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

const yearColumn = (label: string): string => label.replace(/末$/, "");
const isSummaryRow = (row: string[]): boolean => (row[ELEMENT] ?? "").endsWith("SummaryOfBusinessResults");

/** The report's key figures (主要な経営指標等の推移): one row per item and scope, one column per year,
 *  latest year first. The values are left as EDINET wrote them. */
export function summaryTable(csv: XbrlCsv): XbrlCsv {
  const rows = csv.rows.filter(isSummaryRow);
  const years = [...new Set(rows.map((row) => yearColumn(row[RELATIVE_YEAR] ?? "")))].sort((left, right) => yearRank(left) - yearRank(right));
  const lines = new Map<string, Map<string, string>>();
  const labels = new Map<string, string[]>();
  rows.forEach((row) => {
    const label = [row[NAME] || row[ELEMENT] || "", row[SCOPE] ?? "", row[UNIT] ?? ""];
    const key = label.join("\t");
    if (!labels.has(key)) labels.set(key, label);
    const cells = lines.get(key) ?? new Map<string, string>();
    const year = yearColumn(row[RELATIVE_YEAR] ?? "");
    if (!cells.has(year)) cells.set(year, row[VALUE] ?? "");
    lines.set(key, cells);
  });
  const header = ["項目", "連結・個別", "単位", ...years];
  return { header, rows: [...labels].map(([key, label]) => [...label, ...years.map((year) => lines.get(key)?.get(year) ?? "")]) };
}

const YEAR_RE = /^\d{4}$/;
/** At most this many fiscal years in one search: each can take a minute of polite, spaced requests. */
export const MAX_FISCAL_YEARS = 3;

/** "2024" or "2022-2024" as the years, latest first; null when it is neither or spans too many. */
export function parseFiscalYears(text: string): number[] | null {
  const parts = text.split("-");
  if (parts.length > 2 || !parts.every((part) => YEAR_RE.test(part))) return null;
  const first = Number(parts[0]);
  const last = Number(parts[parts.length - 1]);
  if (last < first || last - first + 1 > MAX_FISCAL_YEARS) return null;
  return Array.from({ length: last - first + 1 }, (_, offset) => last - offset);
}
