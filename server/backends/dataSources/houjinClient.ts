// The corporate-number Web-API over the network. The application ID travels in the query (`id`),
// so every failure passes through keyRedaction before it leaves here.
import { createPacer, type Pace } from "./requestPacer.js";
import { couldNotRead, fetchBounded, type Fetch, type FetchLimits } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import { nameUrl, numberUrl, parseHoujinCsv, refusalOf, type HoujinAnswer } from "./houjinParse.js";

const LABEL = "The corporate-number Web-API";
const MB = 1024 * 1024;
const LIMITS: FetchLimits = { label: LABEL, timeoutMs: 30_000, maxBytes: 16 * MB };
/** The agency does not publish its limit; a 403 says it was reached. */
export const CALL_INTERVAL_MS = 1000;
const APP_ID: KeyParam = { name: "id", placeholder: "<application id>" };
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;

export interface HoujinDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to the API, from any caller, takes one. */
  pace: Pace;
}

const houjinPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultHoujinDeps = (): HoujinDeps => ({ fetch, pace: houjinPace });

function refused(status: number, body: string): string {
  if (status === HTTP_BAD_REQUEST) return `the corporate-number Web-API refused the request: ${refusalOf(body) || "status 400"}`;
  if (status === HTTP_FORBIDDEN) return "the corporate-number Web-API is limiting this application ID after many requests (status 403); try again later";
  if (status === HTTP_NOT_FOUND) return "the corporate-number Web-API did not accept the application ID (status 404): check the ID saved in Settings";
  return `the corporate-number Web-API could not answer (status ${status})`;
}

async function readCsv(url: string, deps: HoujinDeps): Promise<Parsed<HoujinAnswer>> {
  await deps.pace();
  const fetched = await fetchBounded(url, deps.fetch, LIMITS);
  if (!fetched.ok) return fetched;
  const body = fetched.value.body.toString("utf8");
  if (fetched.value.status !== HTTP_OK) return { ok: false, error: refused(fetched.value.status, body) };
  const answer = parseHoujinCsv(body);
  return answer ? { ok: true, value: answer } : { ok: false, error: couldNotRead(LABEL, `the answer (status ${fetched.value.status}) was not its CSV`) };
}

const getCsv = async (url: string, key: string, deps: HoujinDeps): Promise<Parsed<HoujinAnswer>> => redacted(await readCsv(url, deps), key, APP_ID);

export async function searchHoujinByName(key: string, name: string, deps: HoujinDeps = defaultHoujinDeps()): Promise<Parsed<HoujinAnswer>> {
  return getCsv(nameUrl(key, name), key, deps);
}

export async function fetchHoujinNumbers(
  key: string,
  numbers: string[],
  history: boolean,
  deps: HoujinDeps = defaultHoujinDeps(),
): Promise<Parsed<HoujinAnswer>> {
  return getCsv(numberUrl(key, numbers, history), key, deps);
}
