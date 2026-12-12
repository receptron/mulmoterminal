// SEC EDGAR over the network: the company list for a search, a company's XBRL facts for a fetch.
// There is no key; SEC asks every automated client to name a contact in its User-Agent, so the
// contact the user saved stands where a key would, and is kept out of every failure like one.
import { createPacer, type Pace } from "./requestPacer.js";
import { fetchBounded, jsonBody, type Fetch, type FetchLimits } from "./fetchBounded.js";
import { redacted, type KeyParam } from "./keyRedaction.js";
import type { Parsed } from "./parsed.js";
import { SEC_ACCESS_URL, SEC_TICKERS_URL, companyFactsUrl, parseCompanyFacts, parseTickers, userAgentFor, type SecCompany, type SecFacts } from "./secParse.js";

const MB = 1024 * 1024;
const LABEL = "SEC EDGAR";
const LIST_LIMITS: FetchLimits = { label: LABEL, timeoutMs: 60_000, maxBytes: 8 * MB };
const FACTS_LIMITS: FetchLimits = { label: LABEL, timeoutMs: 60_000, maxBytes: 128 * MB };
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
/** Half of the ten requests a second SEC's fair-access policy allows. */
export const CALL_INTERVAL_MS = 200;
const CONTACT: KeyParam = { name: "User-Agent", placeholder: "<contact>" };

export interface SecDeps {
  fetch: Fetch;
  /** Waits for this request's turn; every request to SEC, from any caller, takes one. */
  pace: Pace;
}

const secPace = createPacer(CALL_INTERVAL_MS, { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });

export const defaultSecDeps = (): SecDeps => ({ fetch, pace: secPace });

const notAContact = `the SEC EDGAR contact is not an email address. SEC asks every automated client to name one (${SEC_ACCESS_URL}); save the user's own in Settings > Integrations > Data sources.`;

const refused = (status: number): string =>
  status === HTTP_NOT_FOUND
    ? "SEC EDGAR has no XBRL financial data for that CIK (status 404): the company may not file XBRL, or the CIK is wrong"
    : `SEC EDGAR refused the request (status ${status}); a 403 usually means it did not accept the contact (${SEC_ACCESS_URL})`;

async function getJsonAs(url: string, agent: string, limits: FetchLimits, deps: SecDeps): Promise<Parsed<unknown>> {
  await deps.pace();
  const fetched = await fetchBounded(url, deps.fetch, limits, { "User-Agent": agent, Accept: "application/json" });
  if (!fetched.ok) return fetched;
  return fetched.value.status === HTTP_OK ? jsonBody(fetched.value, LABEL) : { ok: false, error: refused(fetched.value.status) };
}

// A contact that is not an email address is never sent, so it is not looked for in the error: a
// short one ("not an") would otherwise be cut out of the very message explaining it.
async function getJson(url: string, contact: string, limits: FetchLimits, deps: SecDeps): Promise<Parsed<unknown>> {
  const agent = userAgentFor(contact);
  if (!agent) return { ok: false, error: notAContact };
  return redacted(await getJsonAs(url, agent, limits, deps), contact.trim(), CONTACT);
}

export async function fetchCompanies(contact: string, deps: SecDeps = defaultSecDeps()): Promise<Parsed<SecCompany[]>> {
  const answer = await getJson(SEC_TICKERS_URL, contact, LIST_LIMITS, deps);
  return answer.ok ? { ok: true, value: parseTickers(answer.value) } : answer;
}

export async function fetchCompanyFacts(contact: string, cik: string, deps: SecDeps = defaultSecDeps()): Promise<Parsed<SecFacts>> {
  const answer = await getJson(companyFactsUrl(cik), contact, FACTS_LIMITS, deps);
  if (!answer.ok) return answer;
  const facts = parseCompanyFacts(answer.value);
  return facts ? { ok: true, value: facts } : { ok: false, error: "SEC EDGAR's answer holds no XBRL facts" };
}
