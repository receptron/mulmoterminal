// Plugins the user installed into the workspace ledger, `<workspace>/plugins/plugins.json` — the
// ledger MulmoClaude keeps (receptron/mulmoclaude docs/plugin-runtime.md), read with the same code
// (`@mulmoclaude/core/runtime-plugins`) so a plugin installed through either app loads in both.
// A broken entry is logged and skipped; it never stops the server from starting.
import fs from "fs";
import path from "path";
import {
  loadPluginFromCacheDir,
  parseLedger,
  prepareLedgerEntry,
  type LedgerEntry,
  type RuntimePlugin,
  type RuntimePluginLogger,
} from "@mulmoclaude/core/runtime-plugins";
import { createPluginRuntime } from "./pluginRuntime.js";

const LOG_PREFIX = "[plugins/runtime]";

const log: RuntimePluginLogger = {
  info: (message, data) => console.info(LOG_PREFIX, message, data),
  warn: (message, data) => console.warn(LOG_PREFIX, message, data),
  error: (message, data) => console.error(LOG_PREFIX, message, data),
};

export interface RuntimePluginPaths {
  pluginsDir: string;
  cacheDir: string;
  ledger: string;
}

// MulmoClaude's layout (its WORKSPACE_PATHS.plugins / pluginCache / pluginsLedger).
export const runtimePluginPaths = (workspace: string): RuntimePluginPaths => {
  const pluginsDir = path.join(workspace, "plugins");
  return { pluginsDir, cacheDir: path.join(pluginsDir, ".cache"), ledger: path.join(pluginsDir, "plugins.json") };
};

// The ledger's JSON, `[]` when there is none (nothing installed), or null when it is there but cannot
// be read or parsed — which a caller may treat differently from "empty".
function readLedgerFile(ledger: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(ledger, "utf8"));
  } catch (err) {
    // No ledger is the ordinary case (nothing installed); anything else is worth a line.
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    log.warn("ledger unreadable", { ledger, error: String(err) });
    return null;
  }
}

// Set by the test runner so a spec that imports the registry never reads the developer's own ledger.
const SKIP_ENV = "MULMOTERMINAL_SKIP_INSTALLED_PLUGINS";

// What each unpacked folder loaded as, so reading the ledger again while the server runs (#3714) keeps
// the plugins it already has: their factories are not called a second time, and whatever they set up
// is not duplicated. The folder is keyed by the package file's bytes, so a key names one exact plugin.
const loadedByCachePath = new Map<string, RuntimePlugin>();

// Only what the ledger holds now is remembered: a replaced or removed plugin is forgotten, so a server
// that reloads for days does not keep every version it ever loaded.
function forgetAllBut(current: readonly RuntimePlugin[]): void {
  const keep = new Set(current.map((plugin) => plugin.cachePath));
  [...loadedByCachePath.keys()].filter((cachePath) => !keep.has(cachePath)).forEach((cachePath) => loadedByCachePath.delete(cachePath));
}

/** How many loaded plugins are remembered for reuse: what the ledger held at the last read. */
export const rememberedPluginCount = (): number => loadedByCachePath.size;

async function loadEntry(entry: LedgerEntry, paths: RuntimePluginPaths): Promise<RuntimePlugin | null> {
  const cachePath = prepareLedgerEntry(entry, paths, log);
  if (cachePath === null) return null;
  const known = loadedByCachePath.get(cachePath);
  if (known !== undefined) return known;
  const plugin = await loadPluginFromCacheDir(entry.name, entry.version, cachePath, { runtimeFor: createPluginRuntime, log });
  if (plugin !== null) loadedByCachePath.set(cachePath, plugin);
  return plugin;
}

/** The installed plugins, or null when the ledger is there but unreadable (a half-saved hand edit, say):
 *  at start that means none are loaded, but a reload keeps what it already offers until it reads. */
export async function loadInstalledPluginsOrNull(workspace: string): Promise<RuntimePlugin[] | null> {
  if (process.env[SKIP_ENV] === "1") return [];
  const paths = runtimePluginPaths(workspace);
  const raw = readLedgerFile(paths.ledger);
  if (raw === null) return null;
  const entries = parseLedger(raw);
  const loaded: RuntimePlugin[] = [];
  for (const entry of entries) {
    const plugin = await loadEntry(entry, paths);
    if (plugin) loaded.push(plugin);
  }
  forgetAllBut(loaded);
  if (entries.length > 0) log.info("loaded", { requested: entries.length, succeeded: loaded.length });
  return loaded;
}

export async function loadInstalledPlugins(workspace: string): Promise<RuntimePlugin[]> {
  return (await loadInstalledPluginsOrNull(workspace)) ?? [];
}
