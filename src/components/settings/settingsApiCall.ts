// The Settings sections' one request shape: a JSON answer or an error sentence, never a throw. A
// refusal keeps its body, for a caller whose server explains itself with more than `error`.
import { isRecord } from "../../../common/isRecord";
import { fetchWithTimeout } from "../../utils/fetchWithTimeout";

export type SettingsCallResult = { ok: true; value: unknown } | { ok: false; error: string; body: unknown };

export async function callSettingsApi(url: string, init?: RequestInit, timeoutMs?: number): Promise<SettingsCallResult> {
  try {
    const res = await fetchWithTimeout(url, init, timeoutMs);
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, value: body };
    return { ok: false, error: isRecord(body) && typeof body.error === "string" ? body.error : `HTTP ${res.status}`, body };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), body: null };
  }
}

export const malformed = (what: string): { ok: false; error: string } => ({ ok: false, error: `unexpected answer from ${what}` });
