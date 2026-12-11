// The Data sources section's calls to /api/data-source-keys (server/config/data-source-key-routes.ts).
// Every call answers each source's origin and whether a key is saved, or an error sentence; no answer ever holds a key.
import { isRecord } from "../../../common/isRecord";
import { isDataSourceId, type DataSourceId } from "../../../common/dataSources";
import type { DataSourceKeyOrigin, DataSourceKeyStatus } from "../../../common/dataSourceKeys";
import { callSettingsApi, malformed } from "./settingsApiCall";

const API = "/api/data-source-keys";

export type KeyAnswer = { ok: true; value: DataSourceKeyStatus[] } | { ok: false; error: string };

const ORIGINS: readonly DataSourceKeyOrigin[] = ["env", "settings", "none"];
const isOrigin = (value: unknown): value is DataSourceKeyOrigin => ORIGINS.some((origin) => origin === value);
const isStatus = (value: unknown): value is DataSourceKeyStatus =>
  isRecord(value) && isDataSourceId(value.id) && isOrigin(value.origin) && typeof value.saved === "boolean";

async function call(url: string, init?: RequestInit): Promise<KeyAnswer> {
  const answer = await callSettingsApi(url, init);
  if (!answer.ok) return { ok: false, error: answer.error };
  const sources = isRecord(answer.value) ? answer.value.sources : null;
  if (!Array.isArray(sources) || !sources.every(isStatus)) return malformed(API);
  return { ok: true, value: sources };
}

export const loadDataSourceKeys = (): Promise<KeyAnswer> => call(API);

export const saveDataSourceKey = (id: DataSourceId, value: string): Promise<KeyAnswer> =>
  call(`${API}/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value }) });

export const removeDataSourceKey = (id: DataSourceId): Promise<KeyAnswer> => call(`${API}/${id}`, { method: "DELETE" });
