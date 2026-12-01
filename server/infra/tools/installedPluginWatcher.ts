// Reads the installed-plugin ledger again when `plugins/` changes, while the server runs (#3714): an
// install from the CLI, from Settings, from MulmoClaude on the same workspace, or a hand edit of
// `plugins.json` is offered without a restart. The decisions are in ledgerReloadScheduler.ts.
import fs from "fs";
import { INSTALLED_PLUGINS_CHANGED_CHANNEL } from "../../../common/installedPlugins.js";
import { createReloadScheduler } from "./ledgerReloadScheduler.js";

// Long enough to gather an install's file writes and rename, short enough to feel immediate.
const QUIET_MS = 300;
// Set by the test runner so a spec never watches the developer's own workspace.
const SKIP_ENV = "MULMOTERMINAL_SKIP_INSTALLED_PLUGINS";

export interface InstalledPluginWatcherDeps {
  pluginsDir: string;
  reload: () => Promise<{ before: string[]; after: string[] }>;
  publish: (channel: string, data: unknown) => void;
}

/** Starts watching; returns the function that stops it. Watching never stops the server. */
export function watchInstalledPlugins(deps: InstalledPluginWatcherDeps): () => void {
  if (process.env[SKIP_ENV] === "1") return () => undefined;
  const scheduler = createReloadScheduler({
    reload: async () => {
      const { before, after } = await deps.reload();
      // Logged on every reload, not only when the names change: new bytes of one version keep its name,
      // and the guides tell an author to look for this line after reinstalling.
      console.info("[plugins/runtime] reloaded", { before, after });
      // Published on every reload, not only when the names change: new bytes of one version keep its name.
      deps.publish(INSTALLED_PLUGINS_CHANGED_CHANNEL, { tools: after });
    },
    setTimer: (run, delayMs) => setTimeout(run, delayMs),
    clearTimer: (timer) => clearTimeout(timer),
    quietMs: QUIET_MS,
    onError: (err) => console.warn("[plugins/runtime] reload failed — the plugins offered before stay offered", err),
  });
  try {
    // The folder an install writes into; made here so it can be watched before the first install.
    fs.mkdirSync(deps.pluginsDir, { recursive: true });
    const watcher = fs.watch(deps.pluginsDir, (_event, fileName) => scheduler.notice(fileName === null ? null : String(fileName)));
    // Read once now: a change between the registry's first read at start and this watch produced no event.
    scheduler.notice(null);
    watcher.on("error", (err) => console.warn(`[plugins/runtime] stopped watching ${deps.pluginsDir}`, err));
    return () => watcher.close();
  } catch (err) {
    console.warn(`[plugins/runtime] cannot watch ${deps.pluginsDir}; installed plugins load at start only`, err);
    return () => undefined;
  }
}
