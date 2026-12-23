import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { configSaveMark, noteConfigSaved, noteConfigSaveFailed, reasonOfRefusal, reasonOfThrow } from "./configSaveFailure";

interface SaveOptions {
  /** For a save that waited its turn: the `configSaveMark()` of when the user asked for it. */
  askedAt?: number;
  /** The value holds every earlier edit of this field, refused ones included. */
  cumulative?: boolean;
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
  { askedAt = configSaveMark(), cumulative = false, explain = true }: SaveOptions = {},
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  let acceptedStatus: number | null = null;
  try {
    const res = await fetchWithTimeout("/api/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) {
      const refusal: unknown = await res.json().catch(() => null);
      if (explain) noteConfigSaveFailed(field, reasonOfRefusal(res.status, refusal));
      return { ok: false };
    }
    acceptedStatus = res.status;
    const body: unknown = await res.json();
    if (explain) noteConfigSaved(askedAt, cumulative ? field : null);
    return { ok: true, value: isRecord(body) ? body[field] : undefined };
  } catch (err) {
    if (explain) noteConfigSaveFailed(field, reasonOfThrow(err, acceptedStatus));
    return { ok: false };
  }
}
