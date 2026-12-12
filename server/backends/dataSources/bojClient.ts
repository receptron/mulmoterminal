// The Bank of Japan's API over the network. A database's list of series can run to ~94 MB (短観),
// so a search reads it one line at a time and keeps only the series its words fit; a fetch follows
// NEXTPOSITION page by page, spaced, as the API's terms forbid many requests in a short time.
// No key is involved.
import { readChunks } from "../../infra/http/readChunks.js";
import { createPacer, type Pace } from "./requestPacer.js";
import { couldNotRead, fetchBounded, type Fetch, type FetchLimits } from "./fetchBounded.js";
import type { Parsed } from "./parsed.js";
import {
  BOJ_API,
  MetadataReader,
  isMixedFrequencyRefusal,
  parseBojData,
  refusalOf,
  type BojData,
  type BojId,
  type BojSeriesData,
  type MetadataMatches,
} from "./bojParse.js";

const MB = 1024 * 1024;
const LABEL = "the Bank of Japan";
const METADATA_TIMEOUT_MS = 60_000;
const MAX_METADATA_BYTES = 256 * MB;
/** A refusal is a few hundred bytes of JSON. */
/** A metadata line is a few hundred characters; one this long means the body is not the list. */
const MAX_LINE_CHARS = 1024 * 1024;
const MAX_REFUSAL_BYTES = 64 * 1024;
const DATA_LIMITS: FetchLimits = { label: LABEL, timeoutMs: 60_000, maxBytes: 64 * MB };
export const CALL_INTERVAL_MS = 1000;
/** Pages of one fetch, each up to the API's 60,000 data points. */
export const MAX_PAGES = 10;

export interface BojDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to the Bank, from any caller, takes one. */
  pace: Pace;
}

const bojPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultBojDeps = (): BojDeps => ({ fetch, pace: bojPace });

const urlOf = (endpoint: string, params: Record<string, string>): string => `${BOJ_API}/${endpoint}?${new URLSearchParams(params).toString()}`;

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function jsonOf(bytes: Uint8Array): Parsed<unknown> {
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch (err) {
    return { ok: false, error: couldNotRead(LABEL, errorText(err)) };
  }
}

/** Splits decoded text into lines, holding an unfinished line as parts so a long one is not re-copied per chunk. */
class LineSplitter {
  private parts: string[] = [];
  private held = 0;
  constructor(private readonly onLine: (line: string) => void) {}

  /** False once a line, finished or not, is longer than any line of a real list. */
  push(text: string): boolean {
    const pieces = text.split("\n");
    const tail = pieces.pop() ?? "";
    if (!pieces.every((piece) => this.emit(piece))) return false;
    this.parts.push(tail);
    this.held += tail.length;
    return this.held <= MAX_LINE_CHARS;
  }

  /** Emits the last line when the body did not end in a newline; false when it is overlong. */
  end(): boolean {
    return this.held === 0 || this.emit("");
  }

  private emit(piece: string): boolean {
    if (this.held + piece.length > MAX_LINE_CHARS) return false;
    this.parts.push(piece);
    this.onLine(this.parts.join("").replace(/\r$/, ""));
    this.parts = [];
    this.held = 0;
    return true;
  }
}

const NOT_THE_LIST = `${LABEL}'s answer is not the list of series its manual describes`;

/** Feeds `onLine` every line of a Shift_JIS body, reading no further than `maxBytes`. */
async function eachLine(reader: ReadableStreamDefaultReader<Uint8Array>, maxBytes: number, onLine: (line: string) => void): Promise<Parsed<null>> {
  const decoder = new TextDecoder("shift_jis");
  const lines = new LineSplitter(onLine);
  let total = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    total += next.value.byteLength;
    const tooLarge = total > maxBytes;
    if (tooLarge || !lines.push(decoder.decode(next.value, { stream: true }))) {
      await reader.cancel();
      return {
        ok: false,
        error: tooLarge ? `${LABEL}'s list of series is too large to read` : NOT_THE_LIST,
      };
    }
  }
  if (!lines.push(decoder.decode()) || !lines.end()) return { ok: false, error: NOT_THE_LIST };
  return { ok: true, value: null };
}

async function refusalFrom(body: ReadableStream<Uint8Array> | null): Promise<string> {
  const chunks = body ? await readChunks(body.getReader(), MAX_REFUSAL_BYTES) : [];
  if (chunks === null) return couldNotRead(LABEL, "its error answer is too large");
  const json = jsonOf(Buffer.concat(chunks));
  return json.ok ? (refusalOf(json.value) ?? `${LABEL} sent JSON where a list of series was expected`) : json.error;
}

async function readMetadata(res: Response, words: string[]): Promise<Parsed<MetadataMatches>> {
  if ((res.headers.get("content-type") ?? "").includes("json")) return { ok: false, error: await refusalFrom(res.body) };
  if (!res.body) return { ok: false, error: couldNotRead(LABEL, "the answer had no body") };
  const reader = new MetadataReader(words);
  const read = await eachLine(res.body.getReader(), MAX_METADATA_BYTES, (line) => reader.line(line));
  return read.ok ? reader.result() : read;
}

/** The series of one database whose name or category holds every word. */
export async function searchBoj(db: string, words: string[], deps: BojDeps = defaultBojDeps()): Promise<Parsed<MetadataMatches>> {
  await deps.pace();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), METADATA_TIMEOUT_MS);
  try {
    const res = await deps.fetch(urlOf("getMetadata", { format: "csv", lang: "jp", db }), { signal: abort.signal });
    return await readMetadata(res, words);
  } catch (err) {
    return { ok: false, error: couldNotRead(LABEL, abort.signal.aborted ? `no answer within ${METADATA_TIMEOUT_MS / 1000}s` : errorText(err)) };
  } finally {
    clearTimeout(timer);
  }
}

/** A refusal because the codes have different frequencies, which fetching them one by one avoids. */
type Fetched<T> = Parsed<T> | { ok: false; error: string; mixedFrequencies: true };

async function page(id: BojId, startPosition: number | null, deps: BojDeps): Promise<Fetched<BojData>> {
  const params = {
    format: "json",
    lang: "jp",
    db: id.db,
    code: id.codes.join(","),
    ...(startPosition === null ? {} : { startPosition: String(startPosition) }),
  };
  const answer = await fetchBounded(urlOf("getDataCode", params), deps.fetch, DATA_LIMITS);
  if (!answer.ok) return answer;
  const json = jsonOf(answer.value.body);
  if (!json.ok) return json;
  const data = parseBojData(json.value);
  return !data.ok && isMixedFrequencyRefusal(json.value) ? { ...data, mixedFrequencies: true } : data;
}

/** Points of a series split across pages are joined under its first appearance. */
function merged(series: BojSeriesData[]): BojSeriesData[] {
  const byCode = new Map<string, BojSeriesData>();
  series.forEach((one) => {
    const seen = byCode.get(one.code);
    byCode.set(one.code, seen ? { ...seen, points: [...seen.points, ...one.points] } : one);
  });
  return [...byCode.values()];
}

export interface BojFetch {
  series: BojSeriesData[];
  /** True when more pages remained after MAX_PAGES. */
  partial: boolean;
}

async function fetchPages(id: BojId, deps: BojDeps): Promise<Fetched<BojFetch>> {
  const series: BojSeriesData[] = [];
  let next: number | null = null;
  for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber++) {
    await deps.pace();
    const answer = await page(id, next, deps);
    if (!answer.ok) return answer;
    series.push(...answer.value.series);
    next = answer.value.nextPosition;
    if (next === null) return { ok: true, value: { series: merged(series), partial: false } };
  }
  return { ok: true, value: { series: merged(series), partial: true } };
}

async function fetchEach(id: BojId, deps: BojDeps): Promise<Parsed<BojFetch>> {
  const series: BojSeriesData[] = [];
  let partial = false;
  for (const code of id.codes) {
    const one = await fetchPages({ db: id.db, codes: [code] }, deps);
    if (!one.ok) return { ok: false, error: one.error };
    series.push(...one.value.series);
    partial ||= one.value.partial;
  }
  return { ok: true, value: { series, partial } };
}

/** Several series in one request; when the Bank refuses them as of different frequencies, one request each. */
export async function fetchBoj(id: BojId, deps: BojDeps = defaultBojDeps()): Promise<Parsed<BojFetch>> {
  const together = await fetchPages(id, deps);
  if (together.ok) return together;
  return "mixedFrequencies" in together && id.codes.length > 1 ? fetchEach(id, deps) : { ok: false, error: together.error };
}
