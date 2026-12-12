// FRED over the network: a search, and for each series asked for its description and then its
// observations, every request paced. The key travels in the URL's query, so every failure leaves
// through `redacted`.
import { createPacer, type Pace } from "./requestPacer.js";
import { fetchBounded, jsonBody, type Fetch, type FetchLimits } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import {
  fredObservationsUrl,
  fredSearchUrl,
  fredSeriesUrl,
  parseObservations,
  parseSeriesList,
  refusalOf,
  type FredSeriesData,
  type FredSeriesList,
} from "./fredParse.js";

const MB = 1024 * 1024;
const LIMITS: FetchLimits = { label: "FRED", timeoutMs: 60_000, maxBytes: 32 * MB };
export const CALL_INTERVAL_MS = 1000;
const API_KEY: KeyParam = { name: "api_key", placeholder: "<API key>" };

export interface FredDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to FRED, from any caller, takes one. */
  pace: Pace;
}

const fredPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultFredDeps = (): FredDeps => ({ fetch, pace: fredPace });

/** The answer as JSON once FRED has not refused it; a refusal explains itself in the body. */
async function getJson(url: string, deps: FredDeps): Promise<Parsed<unknown>> {
  await deps.pace();
  const fetched = await fetchBounded(url, deps.fetch, LIMITS);
  if (!fetched.ok) return fetched;
  const answer = jsonBody(fetched.value, LIMITS.label);
  if (!answer.ok) return answer;
  const refusal = refusalOf(answer.value, fetched.value.status);
  return refusal ? { ok: false, error: refusal } : answer;
}

export async function searchFred(key: string, words: string, deps: FredDeps = defaultFredDeps()): Promise<Parsed<FredSeriesList>> {
  const answer = await getJson(fredSearchUrl(key, words), deps);
  return redacted(answer.ok ? { ok: true, value: parseSeriesList(answer.value) } : answer, key, API_KEY);
}

async function fetchOne(key: string, id: string, years: [number, number] | null, deps: FredDeps): Promise<Parsed<FredSeriesData>> {
  const described = await getJson(fredSeriesUrl(key, id), deps);
  if (!described.ok) return { ok: false, error: `${id}: ${described.error}` };
  const series = parseSeriesList(described.value).series.find((one) => one.id === id);
  if (!series) return { ok: false, error: `FRED has no series ${id}` };
  const observed = await getJson(fredObservationsUrl(key, id, years), deps);
  return observed.ok ? { ok: true, value: { series, points: parseObservations(observed.value) } } : { ok: false, error: `${id}: ${observed.error}` };
}

/** Each series in turn; the first that fails fails the fetch, so a mistyped id is never dropped quietly. */
export async function fetchFred(
  key: string,
  ids: string[],
  years: [number, number] | null,
  deps: FredDeps = defaultFredDeps(),
): Promise<Parsed<FredSeriesData[]>> {
  const fetched: FredSeriesData[] = [];
  for (const id of ids) {
    const one = await fetchOne(key, id, years, deps);
    if (!one.ok) return redacted(one, key, API_KEY);
    fetched.push(one.value);
  }
  return { ok: true, value: fetched };
}
