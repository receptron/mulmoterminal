// Plugins the user installed into the workspace ledger, `<workspace>/plugins/plugins.json` — the
// ledger MulmoClaude keeps (receptron/mulmoclaude docs/plugin-runtime.md), read with the same code
// (`@mulmoclaude/core/runtime-plugins`) so a plugin installed through either app loads in both.
// A broken entry is logged and skipped; it never stops the server from starting.
import fs from "fs";
import path from "path";
import { loadPluginFromCacheDir, parseLedger, prepareLedgerEntry, type RuntimePlugin, type RuntimePluginLogger } from "@mulmoclaude/core/runtime-plugins";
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

function readLedgerFile(ledger: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(ledger, "utf8"));
  } catch (err) {
    // No ledger is the ordinary case (nothing installed); anything else is worth a line.
    if (!(err instanceof Error && "code" in err && err.code === "ENOENT"))
      log.warn("ledger unreadable — no installed plugins loaded", { ledger, error: String(err) });
    return [];
  }
}

// Set by the test runner so a spec that imports the registry never reads the developer's own ledger.
const SKIP_ENV = "MULMOTERMINAL_SKIP_INSTALLED_PLUGINS";

export async function loadInstalledPlugins(workspace: string): Promise<RuntimePlugin[]> {
  if (process.env[SKIP_ENV] === "1") return [];
  const paths = runtimePluginPaths(workspace);
  const entries = parseLedger(readLedgerFile(paths.ledger));
  const loaded: RuntimePlugin[] = [];
  for (const entry of entries) {
    const cachePath = prepareLedgerEntry(entry, paths, log);
    const plugin = cachePath === null ? null : await loadPluginFromCacheDir(entry.name, entry.version, cachePath, { runtimeFor: createPluginRuntime, log });
    if (plugin) loaded.push(plugin);
  }
  if (entries.length > 0) log.info("loaded", { requested: entries.length, succeeded: loaded.length });
  return loaded;
}
