// Loads the Views of the plugins the user installed into the workspace ledger. The server lists them
// (/api/plugins/runtime/list); each one's `dist/vue.js` is imported from the server, its bare `vue`
// and `gui-chat-protocol/vue` imports resolving to the host's copies through index.html's importmap.
// One plugin failing to load is logged and leaves the rest, and the app, alone.
//
// The server reads the ledger again while it runs (#3714) and says so on a pubsub channel; the page
// then lists again, loads what is new or reinstalled, and drops what was removed.
import { removeInstalledPlugin, replaceInstalledPlugin } from "./plugins-registry";
import { wrapWithPluginRuntime } from "./composables/pluginRuntime";
import { usePubSub } from "./composables/usePubSub";
import { fetchWithTimeout } from "./utils/fetchWithTimeout";
import { listedRuntimePlugins, runtimePluginView, type ListedRuntimePlugin } from "./utils/runtimePluginModule";
import { planViewSync, viewAssetBase, viewKey } from "./utils/installedViewSync";
import { INSTALLED_PLUGINS_CHANGED_CHANNEL } from "../common/installedPlugins";

const HTTP_NOT_FOUND = 404;

// Tool name → the key its View was loaded from (see installedViewSync.ts).
const loadedViews = new Map<string, string>();

async function stylesheetOf(plugin: ListedRuntimePlugin): Promise<string | undefined> {
  const url = `${viewAssetBase(plugin)}/dist/style.css`;
  try {
    const res = await fetchWithTimeout(url);
    return res.ok ? await res.text() : undefined;
  } catch (err) {
    console.warn(`[plugins/runtime] ${plugin.name}: stylesheet not loaded from ${url}`, err);
    return undefined;
  }
}

// A plugin may ship no View at all (MulmoClaude asks the same way). Any other failure throws, and the
// View loaded before stays in place rather than a transient error taking it away.
async function shipsView(url: string): Promise<boolean> {
  const res = await fetchWithTimeout(url, { method: "HEAD" });
  if (res.status === HTTP_NOT_FOUND) return false;
  if (!res.ok) throw new Error(`HEAD ${url} → HTTP ${res.status}`);
  return true;
}

function noView(plugin: ListedRuntimePlugin, why: string): void {
  // Recorded, so a plugin without a View is not asked for again on every change.
  loadedViews.set(plugin.toolName, viewKey(plugin));
  removeInstalledPlugin(plugin.toolName);
  console.info(`[plugins/runtime] ${plugin.name}: ${why} — its results are not drawn`);
}

async function loadOne(plugin: ListedRuntimePlugin): Promise<void> {
  const url = `${viewAssetBase(plugin)}/dist/vue.js`;
  if (!(await shipsView(url))) return noView(plugin, "ships no dist/vue.js");
  const css = stylesheetOf(plugin);
  const mod: unknown = await import(/* @vite-ignore */ url);
  const view = runtimePluginView(mod);
  if (view === null) return noView(plugin, `${url} exports no plugin.viewComponent`);
  loadedViews.set(plugin.toolName, viewKey(plugin));
  const viewComponent = wrapWithPluginRuntime(plugin.name, plugin.toolName, view);
  const stylesheet = await css;
  if (!replaceInstalledPlugin({ toolName: plugin.toolName, viewComponent, ...(stylesheet === undefined ? {} : { css: stylesheet }) })) {
    console.warn(`[plugins/runtime] ${plugin.name}: "${plugin.toolName}" is drawn by a View this app ships`);
  }
}

async function syncOnce(): Promise<void> {
  try {
    const res = await fetchWithTimeout("/api/plugins/runtime/list");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { load, drop } = planViewSync(loadedViews, listedRuntimePlugins(await res.json()));
    drop.forEach((toolName) => {
      loadedViews.delete(toolName);
      removeInstalledPlugin(toolName);
    });
    const results = await Promise.allSettled(load.map(loadOne));
    results.forEach((result, index) => {
      if (result.status === "rejected") console.warn(`[plugins/runtime] ${load[index]?.name ?? "?"}: View did not load`, result.reason);
    });
  } catch (err) {
    console.warn("[plugins/runtime] installed plugins not loaded: /api/plugins/runtime/list failed", err);
  }
}

// One sync at a time; a change that arrives during one asks for exactly one more after it.
let running: Promise<void> | null = null;
let again = false;

export async function loadInstalledPluginViews(): Promise<void> {
  if (running !== null) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })();
  try {
    await running;
  } finally {
    running = null;
  }
}

/** Load the Views now, and again whenever the server reloads its ledger or the socket (re)connects. */
export function followInstalledPluginViews(): void {
  const { subscribe, onConnect } = usePubSub();
  subscribe(INSTALLED_PLUGINS_CHANGED_CHANNEL, () => void loadInstalledPluginViews());
  // The FIRST connect too: a change between the read below and joining the channel sends nothing here.
  onConnect(() => void loadInstalledPluginViews());
  void loadInstalledPluginViews();
}
