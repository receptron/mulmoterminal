import { isRecord } from "../../common/isRecord";
import { sameJson } from "../../common/sameJson";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { noteConfigWriteTaken } from "./configWrites";
import {
  configSaveTicket,
  mayBeSaved,
  noteConfigSaved,
  noteConfigSaveFailed,
  reasonOfRefusal,
  reasonOfThrow,
  type ConfigSaveReason,
  type SaveDraft,
} from "./configSaveFailure";

interface SaveOptions {
  /** For a save that waited its turn: the `configSaveTicket()` of when the user asked for it. */
  askedAt?: number;
  draft?: SaveDraft | null;
  /** False for a save made outside Settings, whose failure Settings has no business explaining. */
  explain?: boolean;
}

// POST a single config field as a partial update; the server keeps the other fields, so this
// never clobbers them. Returns the server's echoed value for that field (or `{ ok: false }` on
// failure) so each caller can update just its own singleton ref.
//
// Module of its own rather than a private helper inside useAppConfig, because a setting's saver
// belongs next to the ref it writes — the settings that live in their own module (copy-on-select,
// the cockpit line counts, the terminal font family) would otherwise have to route their one save
// through the config composable, which knows nothing else about them.
//
// `unknown`, not a caller-named `T`: this is the server's echo, and a type argument would let each
// caller DECLARE the shape it wanted rather than check it.
//
// Why a save failed goes to `configSaveFailure`, which Settings shows, not back to the caller.
export async function postConfigField(
  field: string,
  value: unknown,
  { askedAt = configSaveTicket(), draft = null, explain = true }: SaveOptions = {},
): Promise<{ ok: true; value: unknown } | { ok: false; mayBeSaved?: boolean }> {
  const request = { askedAt, draft };
  const fail = (reason: ConfigSaveReason) => {
    if (explain) noteConfigSaveFailed(request, reason);
    return { ok: false as const, mayBeSaved: mayBeSaved(reason) };
  };
  let answeredStatus: number | null = null;
  try {
    const res = await fetchWithTimeout("/api/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    answeredStatus = res.status;
    const body: unknown = await res.json();
    if (!res.ok) return fail(reasonOfRefusal(res.status, body));
    // The server always echoes the field, so an answer without it is not the server's.
    if (!isRecord(body) || !Object.hasOwn(body, field)) return fail({ kind: "unclear", status: res.status });
    // A draft the server shortened may lack a refused edit, so only one kept as sent settles anything.
    const keptAsSent = draft === null || sameJson(body[field], value);
    if (explain && keptAsSent) noteConfigSaved(request);
    noteConfigWriteTaken();
    return { ok: true, value: body[field] };
  } catch (err) {
    return fail(reasonOfThrow(err, answeredStatus));
  }
}
