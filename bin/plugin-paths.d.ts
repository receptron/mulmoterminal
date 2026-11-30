export interface PluginPaths {
  pluginsDir: string;
  ledgerPath: string;
  cacheDir: string;
}
export declare const pluginPathsFor: (workspace: string) => PluginPaths;
