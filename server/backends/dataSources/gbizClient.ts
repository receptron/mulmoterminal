// gBizINFO's REST API: a search for companies by name or corporate number, and a company's whole
// record read one part at a time. The token travels in a request header; every failure still
// passes through keyRedaction, since a runtime's message is not ours to vouch for.
import { createPacer, type Pace } from "./requestPacer.js";
import { couldNotRead, fetchBounded, type Fetch, type Fetched, type FetchLimits } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import {
  GBIZ_API,
  GBIZ_LISTS,
  GBIZ_TOKEN_HEADER,
  MAX_CANDIDATES,
  parseCompanies,
  recordOf,
  refusalOf,
  type GbizCompany,
  type GbizList,
  type GbizQuery,
} from "./gbizParse.js";

const LABEL = "gBizINFO";
const MB = 1024 * 1024;
const LIMITS: FetchLimits = { label: LABEL, timeoutMs: 30_000, maxBytes: 16 * MB };
export const CALL_INTERVAL_MS = 1000;
const TOKEN: KeyParam = { name: GBIZ_TOKEN_HEADER, placeholder: "<token>" };

export interface GbizDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to gBizINFO, from any caller, takes one. */
  pace: Pace;
}

const gbizPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultGbizDeps = (): GbizDeps => ({ fetch, pace: gbizPace });

function jsonOf(fetched: Fetched): Parsed<unknown> {
  try {
    return { ok: true, value: JSON.parse(fetched.body.toString("utf8")) };
  } catch {
    return { ok: false, error: couldNotRead(LABEL, `the answer (status ${fetched.status}) was not JSON`) };
  }
}

async function getJson(path: string, key: string, deps: GbizDeps): Promise<Parsed<{ status: number; answer: unknown }>> {
  await deps.pace();
  const fetched = await fetchBounded(`${GBIZ_API}${path}`, deps.fetch, LIMITS, { [GBIZ_TOKEN_HEADER]: key, Accept: "application/json" });
  if (!fetched.ok) return fetched;
  const json = jsonOf(fetched.value);
  return json.ok ? { ok: true, value: { status: fetched.value.status, answer: json.value } } : json;
}

export interface GbizSearch {
  companies: GbizCompany[];
}

export async function searchGbiz(key: string, query: GbizQuery, deps: GbizDeps = defaultGbizDeps()): Promise<Parsed<GbizSearch>> {
  const params = new URLSearchParams({ ...query, limit: String(MAX_CANDIDATES) });
  const got = await getJson(`/v2/hojin?${params.toString()}`, key, deps);
  if (!got.ok) return redacted(got, key, TOKEN);
  const refusal = refusalOf(got.value.answer, got.value.status);
  return redacted(refusal ? { ok: false, error: refusal } : { ok: true, value: { companies: parseCompanies(got.value.answer) } }, key, TOKEN);
}

/** One part of a company's record: the record that answer holds, or null when it holds none. Without
 *  metadata_flg the API leaves out each entry's meta-data, and with it the entry's source (出典元). */
async function part(key: string, corporateNumber: string, segment: string, deps: GbizDeps): Promise<Parsed<Record<string, unknown> | null>> {
  const path = segment === "" ? `/v2/hojin/${corporateNumber}` : `/v2/hojin/${corporateNumber}/${segment}`;
  const got = await getJson(`${path}?metadata_flg=true`, key, deps);
  return redacted(got.ok ? recordOf(got.value.answer, got.value.status) : got, key, TOKEN);
}

export interface GbizRecord {
  basic: Record<string, unknown>;
  finance: Record<string, unknown> | null;
  workplace: Record<string, unknown> | null;
  lists: Map<GbizList["key"], Record<string, unknown> | null>;
  /** Parts that could not be read, each with why; the rest of the record is still usable. */
  unread: string[];
}

const PARTS = ["finance", "workplace", ...GBIZ_LISTS.map((list) => list.key)] as const;

/** The basic record first, which must be there; then each part in turn, a failure noted rather than fatal. */
export async function fetchGbiz(key: string, corporateNumber: string, deps: GbizDeps = defaultGbizDeps()): Promise<Parsed<GbizRecord>> {
  const basic = await part(key, corporateNumber, "", deps);
  if (!basic.ok) return basic;
  if (!basic.value) return { ok: false, error: `gBizINFO holds no company with corporate number ${corporateNumber}` };
  const parts = new Map<string, Record<string, unknown> | null>();
  const unread: string[] = [];
  for (const segment of PARTS) {
    const got = await part(key, corporateNumber, segment, deps);
    if (got.ok) parts.set(segment, got.value);
    else unread.push(`${segment}: ${got.error}`);
  }
  const lists = new Map(GBIZ_LISTS.map((list) => [list.key, parts.get(list.key) ?? null]));
  return { ok: true, value: { basic: basic.value, finance: parts.get("finance") ?? null, workplace: parts.get("workplace") ?? null, lists, unread } };
}
