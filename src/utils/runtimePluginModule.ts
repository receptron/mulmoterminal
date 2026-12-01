// Reading what the server and an installed plugin's `dist/vue.js` hand the browser. Both arrive from
// outside this bundle, so neither is trusted to have the shape it should.
import type { Component } from "vue";
import { isRecord } from "../../common/isRecord";

export interface ListedRuntimePlugin {
  name: string;
  version: string;
  toolName: string;
  assetBase: string;
  /** Names the package file's bytes; absent from a server that predates it. */
  contentKey?: string;
}

const isListedRuntimePlugin = (value: unknown): value is ListedRuntimePlugin =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.version === "string" &&
  typeof value.toolName === "string" &&
  typeof value.assetBase === "string" &&
  value.assetBase.startsWith("/api/plugins/runtime/") &&
  (value.contentKey === undefined || typeof value.contentKey === "string");

/** The well-formed entries of `/api/plugins/runtime/list`; one bad entry does not drop the rest. */
export function listedRuntimePlugins(body: unknown): ListedRuntimePlugin[] {
  const plugins = isRecord(body) ? body.plugins : undefined;
  return Array.isArray(plugins) ? plugins.filter(isListedRuntimePlugin) : [];
}

// A Vue component is an object (an SFC's options) or a function (a functional component).
const isComponent = (value: unknown): value is Component => isRecord(value) || typeof value === "function";

/** The View a plugin's Vue entry exports — gui-chat-protocol's `plugin.viewComponent`, as a named
 *  `plugin` export or under the default export — or null when it ships none. */
export function runtimePluginView(mod: unknown): Component | null {
  if (!isRecord(mod)) return null;
  const fromDefault = isRecord(mod.default) ? mod.default.plugin : undefined;
  const plugin = mod.plugin ?? fromDefault;
  const view = isRecord(plugin) ? plugin.viewComponent : undefined;
  return isComponent(view) ? view : null;
}
