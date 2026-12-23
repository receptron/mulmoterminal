import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

// Ask the server to read config.json again (#2627). A refusal keeps the running config and says why:
// the file does not parse, or its keymap would stop the server from starting.
export interface ConfigReloadRefusal {
  ok: false;
  error: string;
  problems: string[];
  /** The server's own answer did not arrive, so it may have adopted the file. */
  unanswered: boolean;
}
export type ConfigReloadOutcome = { ok: true } | ConfigReloadRefusal;

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

export async function reloadConfigFile(): Promise<ConfigReloadOutcome> {
  try {
    const res = await fetchWithTimeout("/api/config/reload", { method: "POST" });
    if (res.ok) return { ok: true };
    const body: unknown = await res.json().catch(() => null);
    if (!isRecord(body) || typeof body.error !== "string") return { ok: false, error: `HTTP ${res.status}`, problems: [], unanswered: true };
    return { ok: false, error: body.error, problems: strings(body.problems), unanswered: false };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), problems: [], unanswered: true };
  }
}
