// A browse request whose `~` or drive spelling could also name an entry at the pane's root (#4078).
// The pane rebases a file outside its root to `?cwd=~&path=a.md`, and the server expands a leading
// `~` in `path`, so a root folder named `~` (or `C:` on a POSIX machine) makes its own files read —
// and save — as the home directory's. The pane says which root it is looking at in `ROOT_PARAM`; the
// server refuses such a request with `AMBIGUOUS_FIELD` naming the entry, and the pane decides from
// that field and never from the error sentence.
import { isRecord } from "./isRecord.js";

export const ROOT_PARAM = "within";
export const AMBIGUOUS_FIELD = "ambiguousWith";
export const AMBIGUOUS_STATUS = 422;

/** The root entry an ambiguous-spelling refusal names, or null for any other body. */
export function ambiguousEntryOf(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const name = body[AMBIGUOUS_FIELD];
  return typeof name === "string" && name !== "" ? name : null;
}
