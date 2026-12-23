import { readonly, ref } from "vue";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

// Ask the server to read config.json again (#2627). A refusal keeps the running config and says why:
// the file does not parse, or its keymap would stop the server from starting.
export type ConfigReloadOutcome = { ok: true } | { ok: false; error: string; problems: string[] };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

const underWay = ref(false);

/** From asking the server until this page is reloaded, or the server says no. What the page shows is
 *  then about to be replaced, so an edit made from it would undo what the server just read. */
export const configFileReloading = readonly(underWay);

export async function reloadConfigFile(): Promise<ConfigReloadOutcome> {
  underWay.value = true;
  const outcome = await askForReload();
  if (!outcome.ok) underWay.value = false;
  return outcome;
}

async function askForReload(): Promise<ConfigReloadOutcome> {
  try {
    const res = await fetchWithTimeout("/api/config/reload", { method: "POST" });
    if (res.ok) return { ok: true };
    const body: unknown = await res.json().catch(() => null);
    const error = isRecord(body) && typeof body.error === "string" ? body.error : `HTTP ${res.status}`;
    return { ok: false, error, problems: isRecord(body) ? strings(body.problems) : [] };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), problems: [] };
  }
}
