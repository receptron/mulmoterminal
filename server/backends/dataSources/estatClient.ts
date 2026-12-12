// e-Stat over the network: one GET, bounded in time and size, its JSON handed to estatParse.
// The request URL carries the application ID, so no failure here ever names the URL.
import { readChunks } from "../../infra/http/readChunks.js";
import { estatDataUrl, estatSearchUrl, parseStatsData, parseStatsList, type EstatData, type EstatTable, type Parsed } from "./estatParse.js";

const REQUEST_TIMEOUT_MS = 60_000;
/** A table's JSON at the row cap below runs to tens of megabytes; past this it is not read. */
const MAX_RESPONSE_BYTES = 128 * 1024 * 1024;
/** e-Stat's own default and maximum rows for one answer. */
const MAX_ROWS = 100_000;
const SEARCH_LIMIT = 20;
const REDACTED = "<application ID>";

export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

async function readJson(res: Response): Promise<unknown> {
  if (Number(res.headers.get("content-length") ?? 0) > MAX_RESPONSE_BYTES) {
    await res.body?.cancel();
    throw new Error("e-Stat's answer is too large to read");
  }
  const chunks = res.body ? await readChunks(res.body.getReader(), MAX_RESPONSE_BYTES) : [];
  if (chunks === null) throw new Error("e-Stat's answer is too large to read");
  return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
}

/** The ID in every form a message can carry it: as typed, as the request URL's query holds it (a space
 *  as +), and percent-encoded. */
function redact(text: string, appId: string): string {
  if (appId === "") return text;
  const inQuery = new URLSearchParams({ appId }).toString().slice("appId=".length);
  return [appId, inQuery, encodeURIComponent(appId)].reduce((redacted, form) => redacted.replaceAll(form, REDACTED), text);
}

/** Every failure leaves this module through here, whatever produced it: e-Stat's own message included. */
function redacted<T>(result: Parsed<T>, appId: string): Parsed<T> {
  return result.ok ? result : { ok: false, error: redact(result.error, appId) };
}

function failureReason(err: unknown, timedOut: boolean): string {
  if (timedOut) return `no answer within ${REQUEST_TIMEOUT_MS / 1000}s`;
  return err instanceof Error ? err.message : String(err);
}

/** The answer's JSON whatever the HTTP status: e-Stat explains a refusal (a bad ID is a 403) in the body.
 *  A failure is returned, not thrown: a runtime's own message can quote the URL, and a thrown error would
 *  carry that original along as its cause. The callers below take the ID out of it. */
async function getJson(url: string, fetchImpl: Fetch): Promise<Parsed<unknown>> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    return { ok: true, value: await readJson(await fetchImpl(url, { signal: abort.signal })) };
  } catch (err) {
    return { ok: false, error: `e-Stat could not be read: ${failureReason(err, abort.signal.aborted)}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchEstat(
  appId: string,
  query: string,
  surveyYears: string | undefined,
  fetchImpl: Fetch = fetch,
): Promise<Parsed<{ tables: EstatTable[]; total: number }>> {
  const answer = await getJson(estatSearchUrl(appId, query, SEARCH_LIMIT, surveyYears), fetchImpl);
  return redacted(answer.ok ? parseStatsList(answer.value) : answer, appId);
}

export async function fetchEstat(appId: string, statsDataId: string, fetchImpl: Fetch = fetch): Promise<Parsed<EstatData>> {
  const answer = await getJson(estatDataUrl(appId, statsDataId, MAX_ROWS), fetchImpl);
  return redacted(answer.ok ? parseStatsData(answer.value) : answer, appId);
}
