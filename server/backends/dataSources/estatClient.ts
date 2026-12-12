// e-Stat over the network: one GET, bounded in time and size, its JSON handed to estatParse.
// The request URL carries the application ID, so every failure leaves through `redacted`.
import { couldNotRead, fetchBounded, type Fetch } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import { estatDataUrl, estatSearchUrl, parseStatsData, parseStatsList, type EstatData, type EstatTable } from "./estatParse.js";

const LIMITS = {
  label: "e-Stat",
  timeoutMs: 60_000,
  /** A table's JSON at the row cap below runs to tens of megabytes; past this it is not read. */
  maxBytes: 128 * 1024 * 1024,
};
/** e-Stat's own default and maximum rows for one answer. */
const MAX_ROWS = 100_000;
const SEARCH_LIMIT = 20;
const APP_ID: KeyParam = { name: "appId", placeholder: "<application ID>" };

/** The answer's JSON whatever the HTTP status: e-Stat explains a refusal (a bad ID is a 403) in the body. */
async function getJson(url: string, fetchImpl: Fetch): Promise<Parsed<unknown>> {
  const answer = await fetchBounded(url, fetchImpl, LIMITS);
  if (!answer.ok) return answer;
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(answer.value.body)) };
  } catch (err) {
    return { ok: false, error: couldNotRead(LIMITS.label, err instanceof Error ? err.message : String(err)) };
  }
}

export async function searchEstat(
  appId: string,
  query: string,
  surveyYears: string | undefined,
  fetchImpl: Fetch = fetch,
): Promise<Parsed<{ tables: EstatTable[]; total: number }>> {
  const answer = await getJson(estatSearchUrl(appId, query, SEARCH_LIMIT, surveyYears), fetchImpl);
  return redacted(answer.ok ? parseStatsList(answer.value) : answer, appId, APP_ID);
}

export async function fetchEstat(appId: string, statsDataId: string, fetchImpl: Fetch = fetch): Promise<Parsed<EstatData>> {
  const answer = await getJson(estatDataUrl(appId, statsDataId, MAX_ROWS), fetchImpl);
  return redacted(answer.ok ? parseStatsData(answer.value) : answer, appId, APP_ID);
}
