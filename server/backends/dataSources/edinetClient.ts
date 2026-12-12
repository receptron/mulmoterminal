// EDINET over the network: the list of filers (no key, cached for a day), a walk back through one
// day's documents list at a time to find a company's annual report, and a filing's converted CSV
// inside its ZIP. Requests are spaced, as EDINET's terms forbid many in a short time. The key
// travels in every request URL, so every failure leaves through `redacted`.
import { unzipSync } from "fflate";
import { createPacer, type Pace } from "./requestPacer.js";
import { couldNotRead, fetchBounded, type Fetch, type FetchLimits } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import { findCompanies, parseCodeList, type EdinetCompany } from "./edinetCodes.js";
import {
  EDINET_CODE_LIST_URL,
  edinetDocumentUrl,
  edinetListUrl,
  filingDays,
  isAnnualReportOf,
  latestEndedYear,
  parseDocumentList,
  parseXbrlCsv,
  refusalOf,
  summaryTable,
  type EdinetDoc,
  type XbrlCsv,
} from "./edinetParse.js";

const MB = 1024 * 1024;
const LIST_LIMITS: FetchLimits = { label: "EDINET", timeoutMs: 60_000, maxBytes: 16 * MB };
const DOCUMENT_LIMITS: FetchLimits = { label: "EDINET", timeoutMs: 120_000, maxBytes: 64 * MB };
const CODE_LIST_LIMITS: FetchLimits = { label: "EDINET's list of filers", timeoutMs: 60_000, maxBytes: 32 * MB };
/** What a ZIP may unpack to, summed over the files read from it. */
const MAX_UNZIPPED_BYTES = 256 * MB;
export const CALL_INTERVAL_MS = 1000;
const CODE_LIST_TTL_MS = 24 * 60 * 60 * 1000;
const KEY: KeyParam = { name: "Subscription-Key", placeholder: "<API key>" };
const CSV_FOLDER = "XBRL_TO_CSV/";
/** The main report's file; an audit report's starts jpaud. */
const MAIN_REPORT_PREFIX = "jpcrp";
const ZIP_CONTENT = "application/octet-stream";
const CODE_LIST_FILE = "EdinetcodeDlInfo.csv";

export interface EdinetDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to EDINET, from any caller, takes one. */
  pace: Pace;
  now: () => Date;
}

const edinetPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultEdinetDeps = (): EdinetDeps => ({ fetch, pace: edinetPace, now: () => new Date() });

/** The files `accept` names, refused once their declared sizes add up past `maxBytes`. */
export function unzipped(body: Uint8Array, accept: (name: string) => boolean, maxBytes = MAX_UNZIPPED_BYTES): Parsed<Record<string, Uint8Array>> {
  let declared = 0;
  try {
    const files = unzipSync(body, {
      filter: (file) => {
        if (!accept(file.name)) return false;
        declared += file.originalSize;
        if (declared > maxBytes) throw new Error("it unpacks to more than can be read");
        return true;
      },
    });
    return { ok: true, value: files };
  } catch (err) {
    return { ok: false, error: `the ZIP could not be opened: ${err instanceof Error ? err.message : String(err)}` };
  }
}

let codeListCache: { at: number; companies: EdinetCompany[] } | null = null;

export function forgetCodeList(): void {
  codeListCache = null;
}

async function companies(deps: EdinetDeps): Promise<Parsed<EdinetCompany[]>> {
  const now = deps.now().getTime();
  if (codeListCache && now - codeListCache.at < CODE_LIST_TTL_MS) return { ok: true, value: codeListCache.companies };
  await deps.pace();
  const answer = await fetchBounded(EDINET_CODE_LIST_URL, deps.fetch, CODE_LIST_LIMITS);
  if (!answer.ok) return answer;
  const files = unzipped(answer.value.body, (name) => name.slice(name.lastIndexOf("/") + 1) === CODE_LIST_FILE);
  if (!files.ok) return { ok: false, error: couldNotRead(CODE_LIST_LIMITS.label, files.error) };
  const [csv] = Object.values(files.value);
  if (!csv) return { ok: false, error: couldNotRead(CODE_LIST_LIMITS.label, `the ZIP held no ${CODE_LIST_FILE}`) };
  const list = parseCodeList(new TextDecoder("shift_jis").decode(csv));
  if (!list.ok) return { ok: false, error: couldNotRead(CODE_LIST_LIMITS.label, list.error) };
  codeListCache = { at: now, companies: list.value };
  return list;
}

function jsonOf(body: Buffer): Parsed<unknown> {
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(body)) };
  } catch (err) {
    return { ok: false, error: couldNotRead("EDINET", err instanceof Error ? err.message : String(err)) };
  }
}

async function documentsOn(key: string, date: string, deps: EdinetDeps): Promise<Parsed<EdinetDoc[]>> {
  await deps.pace();
  const answer = await fetchBounded(edinetListUrl(key, date), deps.fetch, LIST_LIMITS);
  if (!answer.ok) return answer;
  const json = jsonOf(answer.value.body);
  return json.ok ? parseDocumentList(json.value) : json;
}

export interface YearSearch {
  year: number;
  report: EdinetDoc | null;
  daysAsked: number;
}

/** Ask about one day at a time, latest first, until the company's annual report turns up. */
async function annualReportFor(key: string, company: EdinetCompany, year: number, deps: EdinetDeps): Promise<Parsed<YearSearch>> {
  const monthDay = company.fiscalYearEnd;
  const days = monthDay ? filingDays(year, monthDay, deps.now()) : [];
  for (const [asked, day] of days.entries()) {
    const listed = await documentsOn(key, day, deps);
    if (!listed.ok) return listed;
    const report = listed.value.find((doc) => isAnnualReportOf(doc, company.edinetCode));
    if (report) return { ok: true, value: { year, report, daysAsked: asked + 1 } };
  }
  return { ok: true, value: { year, report: null, daysAsked: days.length } };
}

export type EdinetSearch = { kind: "companies"; companies: EdinetCompany[] } | { kind: "reports"; company: EdinetCompany; years: YearSearch[] };

/** With no years named, the latest year that has ended; when its report is not out yet, the one before. */
async function searchYears(key: string, company: EdinetCompany, years: number[] | undefined, deps: EdinetDeps): Promise<Parsed<YearSearch[]>> {
  const latest = company.fiscalYearEnd ? latestEndedYear(company.fiscalYearEnd, deps.now()) : deps.now().getUTCFullYear();
  const found: YearSearch[] = [];
  for (const year of years ?? [latest, latest - 1]) {
    const one = await annualReportFor(key, company, year, deps);
    if (!one.ok) return one;
    found.push(one.value);
    if (!years && one.value.report) break;
  }
  return { ok: true, value: found };
}

export async function searchEdinet(
  key: string,
  query: string,
  years: number[] | undefined,
  deps: EdinetDeps = defaultEdinetDeps(),
): Promise<Parsed<EdinetSearch>> {
  const list = await companies(deps);
  if (!list.ok) return list;
  const matches = findCompanies(list.value, query);
  const [only] = matches;
  if (matches.length !== 1 || !only) return { ok: true, value: { kind: "companies", companies: matches } };
  const found = await searchYears(key, only, years, deps);
  return redacted(found.ok ? { ok: true, value: { kind: "reports", company: only, years: found.value } } : found, key, KEY);
}

export interface EdinetFiling {
  summary: XbrlCsv;
  all: XbrlCsv;
}

function filingOf(files: Record<string, Uint8Array>): Parsed<EdinetFiling> {
  const names = Object.keys(files).sort((left, right) => left.localeCompare(right));
  const main = names.find((name) => name.slice(name.lastIndexOf("/") + 1).startsWith(MAIN_REPORT_PREFIX)) ?? names[0];
  const bytes = main === undefined ? undefined : files[main];
  if (!bytes) return { ok: false, error: "the filing has no CSV converted from its XBRL" };
  const all = parseXbrlCsv(new TextDecoder("utf-16le").decode(bytes));
  return { ok: true, value: { summary: summaryTable(all), all } };
}

export async function fetchEdinet(key: string, docId: string, deps: EdinetDeps = defaultEdinetDeps()): Promise<Parsed<EdinetFiling>> {
  await deps.pace();
  const answer = await fetchBounded(edinetDocumentUrl(key, docId), deps.fetch, DOCUMENT_LIMITS);
  if (!answer.ok) return redacted(answer, key, KEY);
  if (!answer.value.contentType.startsWith(ZIP_CONTENT)) {
    const json = jsonOf(answer.value.body);
    return redacted({ ok: false, error: json.ok ? (refusalOf(json.value) ?? "EDINET sent no file") : json.error }, key, KEY);
  }
  const files = unzipped(answer.value.body, (name) => name.includes(CSV_FOLDER) && name.toLowerCase().endsWith(".csv"));
  return redacted(files.ok ? filingOf(files.value) : { ok: false, error: couldNotRead("EDINET", files.error) }, key, KEY);
}
