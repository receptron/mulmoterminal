// EDINET's list of filers (EdinetcodeDlInfo.csv, inside Edinetcode.zip), read without touching the
// network: who a filer is, and which filers a user's words name. The first line is a banner
// (download date and count); the second is the header, read by name so a reordered column still lands.
// Only filers that must submit annual reports are kept: importData looks for nothing else, and the
// list's individuals (shareholding reports) would otherwise turn up as candidates by their names.
import { parseDelimited } from "../../../common/delimited.js";
import type { Parsed } from "./parsed.js";

export interface EdinetCompany {
  edinetCode: string;
  name: string;
  nameKana: string;
  nameEn: string;
  /** Five digits (the four-digit stock code and a check digit), or "" for an unlisted filer. */
  secCode: string;
  listed: boolean;
  /** "3月31日" as { month: 3, day: 31 }, "2月末日" as { month: 2, day: 31 }; null when the list leaves it empty. */
  fiscalYearEnd: { month: number; day: number } | null;
}

const COLUMNS = {
  edinetCode: "ＥＤＩＮＥＴコード",
  filerType: "提出者種別",
  listed: "上場区分",
  fiscalYearEnd: "決算日",
  name: "提出者名",
  nameEn: "提出者名（英字）",
  nameKana: "提出者名（ヨミ）",
  secCode: "証券コード",
} as const;

/** 提出者種別 of filers that submit annual reports; the rest are individuals or carry "（有価証券報告書等の提出義務者以外）". */
const ANNUAL_REPORT_FILERS = new Set(["内国法人・組合", "外国法人・組合", "外国政府等"]);
const MONTH_DAY_RE = /^(\d{1,2})月(?:(\d{1,2})日|末日)$/;
/** "2月末日" (the month's last day) as 31, which a date built from it clamps to the month's end. */
const MONTH_END = 31;
const EDINET_CODE_RE = /^E\d{5}$/;
const STOCK_CODE_RE = /^\d{4}$/;
const FULL_SEC_CODE_RE = /^\d{5}$/;
/** More than this many companies matching a name is too broad to list. */
export const MAX_CANDIDATES = 10;

export function parseMonthDay(text: string): { month: number; day: number } | null {
  const match = MONTH_DAY_RE.exec(text.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const day = match[2] === undefined ? MONTH_END : Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null;
}

/** A list that lacks a column or names no filer is refused, so a broken download is never taken for "no match". */
export function parseCodeList(text: string): Parsed<EdinetCompany[]> {
  const [, header = [], ...rows] = parseDelimited(text.replace(/^\uFEFF/, ""), ",");
  const missing = Object.values(COLUMNS).filter((column) => !header.includes(column));
  if (missing.length > 0) return { ok: false, error: `the list has no column ${missing.join(", ")}` };
  const at = (row: string[], column: string): string => (row[header.indexOf(column)] ?? "").trim();
  const companies = rows
    .filter((row) => EDINET_CODE_RE.test(at(row, COLUMNS.edinetCode)) && ANNUAL_REPORT_FILERS.has(at(row, COLUMNS.filerType)))
    .map((row) => ({
      edinetCode: at(row, COLUMNS.edinetCode),
      name: at(row, COLUMNS.name),
      nameKana: at(row, COLUMNS.nameKana),
      nameEn: at(row, COLUMNS.nameEn),
      secCode: at(row, COLUMNS.secCode),
      listed: at(row, COLUMNS.listed) === "上場",
      fiscalYearEnd: parseMonthDay(at(row, COLUMNS.fiscalYearEnd)),
    }));
  return companies.length > 0 ? { ok: true, value: companies } : { ok: false, error: "the list names no filer of annual reports" };
}

const LEGAL_FORMS = ["株式会社", "（株）", "(株)", "㈱", "co.,ltd.", "co., ltd.", "inc.", "corporation"];

/** Width, case and spacing folded, and the company-form words dropped, so "トヨタ" finds "トヨタ自動車株式会社". */
export function normalizeName(text: string): string {
  const folded = text.normalize("NFKC").toLowerCase();
  return LEGAL_FORMS.reduce((name, form) => name.replaceAll(form.normalize("NFKC"), ""), folded).replace(/[\s・]/g, "");
}

const rankOf = (company: EdinetCompany, needle: string): number => {
  const exact = [company.name, company.nameKana, company.nameEn].some((name) => normalizeName(name) === needle);
  return (exact ? 0 : 2) + (company.listed ? 0 : 1);
};

/** The filers the words name: by EDINET code or stock code exactly, else by name, an exact name and a
 *  listed company first. */
export function findCompanies(companies: EdinetCompany[], query: string): EdinetCompany[] {
  const words = query.trim();
  if (EDINET_CODE_RE.test(words)) return companies.filter((company) => company.edinetCode === words);
  if (STOCK_CODE_RE.test(words)) return companies.filter((company) => company.secCode.slice(0, 4) === words);
  if (FULL_SEC_CODE_RE.test(words)) return companies.filter((company) => company.secCode === words);
  const needle = normalizeName(words);
  if (needle === "") return [];
  return companies
    .filter((company) => [company.name, company.nameKana, company.nameEn].some((name) => normalizeName(name).includes(needle)))
    .sort((left, right) => rankOf(left, needle) - rankOf(right, needle));
}
