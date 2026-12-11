// The data sources' API keys saved from Settings (#3985), in a file of their own beside config.json
// so that a config shared, pasted into an issue or synced never carries a key. Readable by the
// account only; Windows ignores the mode, which Settings says.
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { DATA_SOURCES, type DataSourceId } from "../../common/dataSources.js";
import {
  dataSourceKeyStatuses,
  parseStoredDataSourceKeys,
  resolveDataSourceKey,
  withDataSourceKey,
  type DataSourceKeyStatus,
  type StoredDataSourceKeys,
} from "../../common/dataSourceKeys.js";
import { renameWithRetry } from "../files/atomic-write.js";

const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIR_MODE = 0o700;

export const DATA_SOURCE_KEYS_FILE = path.join(os.homedir(), ".mulmoterminal", "data-source-keys.json");

export interface DataSourceKeyStore {
  statuses(): Promise<DataSourceKeyStatus[]>;
  /** The key a fetch should use, the environment's first; null when there is none. */
  key(id: DataSourceId): Promise<string | null>;
  save(id: DataSourceId, value: string): Promise<void>;
  remove(id: DataSourceId): Promise<void>;
}

const isMissing = (err: unknown): boolean => err instanceof Error && "code" in err && err.code === "ENOENT";

async function readStored(file: string): Promise<StoredDataSourceKeys> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if (isMissing(err)) return {};
    throw new Error(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  try {
    return parseStoredDataSourceKeys(JSON.parse(text));
  } catch {
    // A hand-edited file that no longer parses holds no usable key; the next save replaces it.
    console.warn(`[data-source-keys] ${file} is not valid JSON; treating it as empty`);
    return {};
  }
}

async function writeStored(file: string, stored: StoredDataSourceKeys): Promise<void> {
  // A fresh name created exclusively: an existing file is never reused, so the mode holds from the first byte.
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await mkdir(path.dirname(file), { recursive: true, mode: PRIVATE_DIR_MODE });
    await writeFile(tmp, `${JSON.stringify(stored, null, 2)}\n`, { mode: PRIVATE_FILE_MODE, flag: "wx" });
    await renameWithRetry(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw new Error(`cannot write ${file}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
}

const envVarOf = (id: DataSourceId): string => DATA_SOURCES.find((source) => source.id === id)?.envVar ?? "";

export function createDataSourceKeyStore(file: string = DATA_SOURCE_KEYS_FILE, env: NodeJS.ProcessEnv = process.env): DataSourceKeyStore {
  // The queue orders changes within this process. Two servers sharing a home are not ordered: with one key the
  // last save wins, which is right; a second source would need withConfigLock (./config-lock.ts) around this.
  let queue: Promise<unknown> = Promise.resolve();
  const change = (id: DataSourceId, value: string | null): Promise<void> => {
    const next = queue.then(async () => writeStored(file, withDataSourceKey(await readStored(file), id, value)));
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    statuses: async () => dataSourceKeyStatuses(env, await readStored(file)),
    key: async (id) => resolveDataSourceKey(env[envVarOf(id)], (await readStored(file))[id]),
    save: (id, value) => change(id, value),
    remove: (id) => change(id, null),
  };
}
