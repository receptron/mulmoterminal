// Which installed-plugin Views the page has to (re)load or drop, given what it loaded and what the
// server lists now (#3714). Pure, so the rule is tested without a browser.
import type { ListedRuntimePlugin } from "./runtimePluginModule";

/** What a View was loaded from: the same name and version with different bytes is a different View. */
export const viewKey = (plugin: ListedRuntimePlugin): string => `${plugin.name}@${plugin.version}#${plugin.contentKey ?? ""}`;

/** The View module's URL. The content key varies it, because the browser keeps an imported module
 *  for the life of the page, keyed by its URL — and a reinstall can keep the name and version. */
export const viewModuleUrl = (plugin: ListedRuntimePlugin): string => {
  const url = `${plugin.assetBase}/dist/vue.js`;
  return plugin.contentKey === undefined ? url : `${url}?k=${encodeURIComponent(plugin.contentKey)}`;
};

export interface ViewSyncPlan {
  load: ListedRuntimePlugin[];
  drop: string[];
}

/** `loaded` maps a tool name to the key its View was loaded from. */
export function planViewSync(loaded: ReadonlyMap<string, string>, listed: readonly ListedRuntimePlugin[]): ViewSyncPlan {
  const listedTools = new Set(listed.map((plugin) => plugin.toolName));
  return {
    load: listed.filter((plugin) => loaded.get(plugin.toolName) !== viewKey(plugin)),
    drop: [...loaded.keys()].filter((toolName) => !listedTools.has(toolName)),
  };
}
