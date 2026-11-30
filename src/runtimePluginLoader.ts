// Loads the Views of the plugins the user installed into the workspace ledger. The server lists them
// (/api/plugins/runtime/list); each one's `dist/vue.js` is imported from the server, its bare `vue`
// and `gui-chat-protocol/vue` imports resolving to the host's copies through index.html's importmap.
// One plugin failing to load is logged and leaves the rest, and the app, alone.
import { registerInstalledPlugin } from "./plugins-registry";
import { wrapWithPluginRuntime } from "./composables/pluginRuntime";
import { fetchWithTimeout } from "./utils/fetchWithTimeout";
import { listedRuntimePlugins, runtimePluginView, type ListedRuntimePlugin } from "./utils/runtimePluginModule";

async function stylesheetOf(plugin: ListedRuntimePlugin): Promise<string | undefined> {
  const url = `${plugin.assetBase}/dist/style.css`;
  try {
    const res = await fetchWithTimeout(url);
    return res.ok ? await res.text() : undefined;
  } catch (err) {
    console.warn(`[plugins/runtime] ${plugin.name}: stylesheet not loaded from ${url}`, err);
    return undefined;
  }
}

async function loadOne(plugin: ListedRuntimePlugin): Promise<void> {
  const url = `${plugin.assetBase}/dist/vue.js`;
  const css = stylesheetOf(plugin);
  const mod: unknown = await import(/* @vite-ignore */ url);
  const view = runtimePluginView(mod);
  if (view === null) {
    console.warn(`[plugins/runtime] ${plugin.name}: ${url} exports no plugin.viewComponent — its results are not drawn`);
    return;
  }
  const viewComponent = wrapWithPluginRuntime(plugin.name, plugin.toolName, view);
  const stylesheet = await css;
  if (!registerInstalledPlugin({ toolName: plugin.toolName, viewComponent, ...(stylesheet === undefined ? {} : { css: stylesheet }) })) {
    console.warn(`[plugins/runtime] ${plugin.name}: "${plugin.toolName}" is drawn by a View this app ships`);
  }
}

export async function loadInstalledPluginViews(): Promise<void> {
  try {
    const res = await fetchWithTimeout("/api/plugins/runtime/list");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const plugins = listedRuntimePlugins(await res.json());
    const results = await Promise.allSettled(plugins.map(loadOne));
    results.forEach((result, index) => {
      if (result.status === "rejected") console.warn(`[plugins/runtime] ${plugins[index]?.name ?? "?"}: View did not load`, result.reason);
    });
  } catch (err) {
    console.warn("[plugins/runtime] installed plugins not loaded: /api/plugins/runtime/list failed", err);
  }
}
