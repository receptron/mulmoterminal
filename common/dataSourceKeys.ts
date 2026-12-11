// What decides a data source's API key (#3985): which value is used, where it came from, what a
// saved key file holds, and what Settings accepts. Pure, so every rule is tested without a disk.
import { isRecord } from "./isRecord.js";
import { DATA_SOURCES, isDataSourceId, type DataSourceId } from "./dataSources.js";

/** env: the environment variable is set and wins. settings: a key saved in Settings. none: neither. */
export type DataSourceKeyOrigin = "env" | "settings" | "none";

export interface DataSourceKeyStatus {
  id: DataSourceId;
  origin: DataSourceKeyOrigin;
  /** A key is saved in Settings, whether or not the environment overrides it — what Remove acts on. */
  saved: boolean;
}

export type StoredDataSourceKeys = Partial<Record<DataSourceId, string>>;

export const MAX_DATA_SOURCE_KEY_CHARS = 512;

const present = (value: string | undefined): value is string => value !== undefined && value.trim() !== "";

/** The key to use: the environment's when set, else the saved one, else null. */
export function resolveDataSourceKey(envValue: string | undefined, storedValue: string | undefined): string | null {
  if (present(envValue)) return envValue.trim();
  if (present(storedValue)) return storedValue;
  return null;
}

export function dataSourceKeyOrigin(envValue: string | undefined, storedValue: string | undefined): DataSourceKeyOrigin {
  if (present(envValue)) return "env";
  if (present(storedValue)) return "settings";
  return "none";
}

/** Every source's origin, in the list's order. */
export function dataSourceKeyStatuses(env: Readonly<Record<string, string | undefined>>, stored: StoredDataSourceKeys): DataSourceKeyStatus[] {
  return DATA_SOURCES.map((source) => ({
    id: source.id,
    origin: dataSourceKeyOrigin(env[source.envVar], stored[source.id]),
    saved: present(stored[source.id]),
  }));
}

/** A saved key file's contents, keeping only known sources with a non-empty string. */
export function parseStoredDataSourceKeys(parsed: unknown): StoredDataSourceKeys {
  if (!isRecord(parsed)) return {};
  return Object.entries(parsed).reduce<StoredDataSourceKeys>((keys, [id, value]) => {
    if (isDataSourceId(id) && typeof value === "string" && value !== "") keys[id] = value;
    return keys;
  }, {});
}

export type DataSourceKeyInput = { ok: true; value: string } | { ok: false; error: string };

// Whitespace or a control character inside a key is a paste that caught something else; sending it
// would fail at the provider with an error that does not say why.
const INNER_BREAK = /[\s\p{Cc}]/u;

/** What Settings accepts as a key. The error never repeats the value. */
export function checkDataSourceKeyInput(value: unknown): DataSourceKeyInput {
  if (typeof value !== "string") return { ok: false, error: "key must be a string" };
  const trimmed = value.trim();
  if (trimmed === "") return { ok: false, error: "key is empty" };
  if (trimmed.length > MAX_DATA_SOURCE_KEY_CHARS) return { ok: false, error: `key is longer than ${MAX_DATA_SOURCE_KEY_CHARS} characters` };
  if (INNER_BREAK.test(trimmed)) return { ok: false, error: "key contains a space or a control character" };
  return { ok: true, value: trimmed };
}

/** The stored keys with one set (value) or removed (null). */
export function withDataSourceKey(stored: StoredDataSourceKeys, id: DataSourceId, value: string | null): StoredDataSourceKeys {
  return DATA_SOURCES.reduce<StoredDataSourceKeys>((next, source) => {
    const kept = source.id === id ? value : stored[source.id];
    if (typeof kept === "string") next[source.id] = kept;
    return next;
  }, {});
}
