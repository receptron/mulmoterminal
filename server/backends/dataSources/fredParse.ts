// FRED's answers as importData uses them, pure: the request URLs, the series a search or a lookup
// returns, a series' observations, and the long table they make. Field names follow FRED's API
// documentation (https://fred.stlouisfed.org/docs/api/fred/).
import { isRecord } from "../../../common/isRecord.js";

export const FRED_API = "https://api.stlouisfed.org/fred";
export const FRED_TERMS_URL = "https://fred.stlouisfed.org/docs/api/terms_of_use.html";
export const FRED_NOTICE = `This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. Terms of use: ${FRED_TERMS_URL}`;
export const MAX_FETCH_SERIES = 10;
export const SEARCH_LIMIT = 20;
const SERIES_ID_RE = /^[A-Z0-9_.]{1,40}$/;
const MAX_QUERY_CHARS = 200;
/** FRED writes a missing observation as a lone dot. */
const MISSING = ".";

/** One to ten series ids, joined by commas: upper-cased, each once. */
export function parseFredIds(id: string): string[] | null {
  const ids = id.split(",").map((part) => part.trim().toUpperCase());
  const valid = ids.every((one) => SERIES_ID_RE.test(one)) && new Set(ids).size === ids.length;
  return valid && ids.length <= MAX_FETCH_SERIES ? ids : null;
}

export const parseFredQuery = (query: string): string | null => {
  const words = query.trim();
  return words === "" || words.length > MAX_QUERY_CHARS ? null : words;
};

const url = (path: string, key: string, params: Record<string, string>): string =>
  `${FRED_API}/${path}?${new URLSearchParams({ ...params, api_key: key, file_type: "json" }).toString()}`;

export const fredSearchUrl = (key: string, words: string): string =>
  url("series/search", key, { search_text: words, order_by: "popularity", limit: String(SEARCH_LIMIT) });

export const fredSeriesUrl = (key: string, id: string): string => url("series", key, { series_id: id });

export function fredObservationsUrl(key: string, id: string, years: [number, number] | null): string {
  const span: Record<string, string> = years ? { observation_start: `${years[0]}-01-01`, observation_end: `${years[1]}-12-31` } : {};
  return url("series/observations", key, { series_id: id, ...span });
}

function text(value: unknown): string {
  if (typeof value === "string") return value.trim();
  return typeof value === "number" ? String(value) : "";
}

/** The explanation FRED gives with an answer that is not data. */
export function refusalOf(answer: unknown, status: number): string | null {
  const message = isRecord(answer) ? text(answer.error_message) : "";
  if (status === 200 && message === "") return null;
  return `FRED refused the request (status ${status})${message ? ": " : ""}${message}`;
}

export interface FredSeries {
  id: string;
  title: string;
  units: string;
  frequency: string;
  seasonalAdjustment: string;
  start: string;
  end: string;
  lastUpdated: string;
  /** Owned by a third party: FRED's terms ask for the owner's permission beyond personal use. */
  copyrighted: boolean;
}

const toSeries = (entry: Record<string, unknown>): FredSeries => ({
  id: text(entry.id),
  title: text(entry.title),
  units: text(entry.units),
  frequency: text(entry.frequency),
  seasonalAdjustment: text(entry.seasonal_adjustment_short) || text(entry.seasonal_adjustment),
  start: text(entry.observation_start),
  end: text(entry.observation_end),
  lastUpdated: text(entry.last_updated),
  copyrighted: /copyright/i.test(text(entry.notes)),
});

export interface FredSeriesList {
  series: FredSeries[];
  /** How many series fit in all, of which `series` is the first page. */
  total: number;
}

export function parseSeriesList(answer: unknown): FredSeriesList {
  const entries = isRecord(answer) && Array.isArray(answer.seriess) ? answer.seriess.filter(isRecord) : [];
  const series = entries.map(toSeries).filter((one) => one.id !== "");
  const count = isRecord(answer) && typeof answer.count === "number" ? answer.count : series.length;
  return { series, total: Math.max(count, series.length) };
}

export interface FredPoint {
  date: string;
  /** As FRED writes it; "" for a missing value. */
  value: string;
}

export function parseObservations(answer: unknown): FredPoint[] {
  const entries = isRecord(answer) && Array.isArray(answer.observations) ? answer.observations.filter(isRecord) : [];
  return entries
    .map((entry) => ({ date: text(entry.date), value: text(entry.value) === MISSING ? "" : text(entry.value) }))
    .filter((point) => point.date !== "");
}

export interface FredSeriesData {
  series: FredSeries;
  points: FredPoint[];
}

export const FRED_TABLE_HEADER = ["series_id", "title", "units", "date", "value"];

export const fredRows = (fetched: FredSeriesData[]): string[][] =>
  fetched.flatMap(({ series, points }) => points.map((point) => [series.id, series.title, series.units, point.date, point.value]));
