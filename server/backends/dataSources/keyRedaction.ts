// A data source's key travels in the request URL's query or a request header, and a failure that
// quotes either would carry it. Every failure a source returns passes through `redacted`, whatever produced it.
import type { Parsed } from "./parsed.js";

export interface KeyParam {
  /** The query parameter the key travels in. */
  name: string;
  /** What stands in its place in a message. */
  placeholder: string;
}

/** The key in every form a message can carry it: as typed, as the URL's query holds it (a space as
 *  +), and percent-encoded. */
export function redactKey(text: string, key: string, param: KeyParam): string {
  if (key === "") return text;
  const inQuery = new URLSearchParams({ v: key }).toString().slice("v=".length);
  return [key, inQuery, encodeURIComponent(key)].reduce((redacted, form) => redacted.replaceAll(form, param.placeholder), text);
}

export function redacted<T>(result: Parsed<T>, key: string, param: KeyParam): Parsed<T> {
  return result.ok ? result : { ok: false, error: redactKey(result.error, key, param) };
}
