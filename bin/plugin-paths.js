// Where a workspace keeps its installed plugins. The server reads the same three paths
// (server/infra/tools/runtime-plugins.ts `runtimePluginPaths`), and a spec holds the two equal:
// bin/ runs as plain JavaScript and cannot import the server's TypeScript.
import { join } from "node:path";

/** The ledger, the package files beside it, and where they are unpacked, for `workspace`. */
export const pluginPathsFor = (workspace) => {
  const pluginsDir = join(workspace, "plugins");
  return { pluginsDir, ledgerPath: join(pluginsDir, "plugins.json"), cacheDir: join(pluginsDir, ".cache") };
};
