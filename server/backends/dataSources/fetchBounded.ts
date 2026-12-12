// One GET to a data source, bounded in time and in size. A failure is returned, not thrown: a
// runtime's own message can quote the URL, which carries the key, and a thrown error would carry
// that original along as its cause. Callers pass the result through keyRedaction.
import { readChunks } from "../../infra/http/readChunks.js";
import type { Parsed } from "./parsed.js";

export type Fetch = (url: string, init: { signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

export interface FetchLimits {
  /** The source's name, as a message says it ("e-Stat"). */
  label: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface Fetched {
  status: number;
  contentType: string;
  body: Buffer;
}

async function readBody(res: Response, limits: FetchLimits): Promise<Buffer> {
  const tooLarge = `${limits.label}'s answer is too large to read`;
  if (Number(res.headers.get("content-length") ?? 0) > limits.maxBytes) {
    await res.body?.cancel();
    throw new Error(tooLarge);
  }
  const chunks = res.body ? await readChunks(res.body.getReader(), limits.maxBytes) : [];
  if (chunks === null) throw new Error(tooLarge);
  return Buffer.concat(chunks);
}

function failureReason(err: unknown, timedOut: boolean, timeoutMs: number): string {
  if (timedOut) return `no answer within ${timeoutMs / 1000}s`;
  return err instanceof Error ? err.message : String(err);
}

export const couldNotRead = (label: string, reason: string): string => `${label} could not be read: ${reason}`;

/** The body whatever the HTTP status: sources explain a refusal in the body. */
export async function fetchBounded(url: string, fetchImpl: Fetch, limits: FetchLimits, headers?: Record<string, string>): Promise<Parsed<Fetched>> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), limits.timeoutMs);
  try {
    const res = await fetchImpl(url, headers ? { signal: abort.signal, headers } : { signal: abort.signal });
    return { ok: true, value: { status: res.status, contentType: res.headers.get("content-type") ?? "", body: await readBody(res, limits) } };
  } catch (err) {
    return { ok: false, error: couldNotRead(limits.label, failureReason(err, abort.signal.aborted, limits.timeoutMs)) };
  } finally {
    clearTimeout(timer);
  }
}

/** The body as JSON, or a failure that names the status the source answered with. */
export function jsonBody(fetched: Fetched, label: string): Parsed<unknown> {
  try {
    return { ok: true, value: JSON.parse(fetched.body.toString("utf8")) };
  } catch {
    return { ok: false, error: couldNotRead(label, `the answer (status ${fetched.status}) was not JSON`) };
  }
}
