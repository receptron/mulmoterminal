// HTTP routes for plugins the user installed into the workspace ledger. Paths and shapes are
// MulmoClaude's (its src/config/apiRoutes.ts `plugins.runtimeList` / `plugins.runtimeAsset`):
//
//   GET /api/plugins/runtime/list                      → { plugins: [{ name, version, toolName, description, assetBase, contentKey }] }
//   GET /api/plugins/runtime/:pkg/:version/{*splat}    → a file of the extracted plugin, e.g. dist/vue.js
//                                                        (`@<contentKey>/dist/vue.js` names the exact bytes)
//
// A View's own calls go to /api/plugin/<toolName>, the route every tool here is dispatched on, so
// MulmoClaude's `/api/plugins/runtime/:pkg/dispatch` is not mounted: nothing in this app would call it.
//
// The file route needs no token because the browser cannot attach one to a module import. What
// bounds it is the registry: only a (pkg, version) this server loaded resolves, and the file must
// be inside that plugin's extracted directory, inside the workspace, as both are on disk now.
import path from "path";
import type { Express, Request, Response } from "express";
import { openVerifiedWithinScope, realpathIfPresent, type VerifiedScope } from "@mulmoclaude/core/files";
import type { RuntimePlugin } from "@mulmoclaude/core/runtime-plugins";
import { runtimePluginAssetContentType, runtimePluginAssetRequest, type RuntimePluginAssetRequest } from "./runtimePluginAssetRequest.js";

interface ListedRuntimePlugin {
  name: string;
  version: string;
  toolName: string;
  description: string;
  assetBase: string;
  // Not in MulmoClaude's listing, which loads Views once: the page here reloads a View when this
  // changes, since a reinstall can keep the name and version (#3714).
  contentKey: string;
}

export const runtimePluginAssetBase = (plugin: Pick<RuntimePlugin, "name" | "version">): string =>
  `/api/plugins/runtime/${encodeURIComponent(plugin.name)}/${encodeURIComponent(plugin.version)}`;

const listed = (plugin: RuntimePlugin): ListedRuntimePlugin => ({
  name: plugin.name,
  version: plugin.version,
  toolName: plugin.definition.name,
  description: plugin.definition.description,
  assetBase: runtimePluginAssetBase(plugin),
  // The cache folder is named by the package file's sha256 (@mulmoclaude/core 7.7.0).
  contentKey: path.basename(plugin.cachePath),
});

// Anchored at the WORKSPACE, as MulmoClaude's pluginAssetScope is: the plugin's own directory can be
// replaced after boot, so it cannot be the root a path is checked against — a link put in its place
// would carry the root wherever it points. The directory is the scope inside that anchor instead,
// and openVerifiedWithinScope refuses it the moment it leads anywhere else.
async function assetScope(plugins: readonly RuntimePlugin[], workspace: string, request: RuntimePluginAssetRequest): Promise<VerifiedScope | null> {
  const { pkg, version, contentKey } = request;
  // A key that is not the loaded one is bytes this server no longer offers: a page from before a reinstall.
  const plugin = plugins.find(
    (entry) => entry.name === pkg && entry.version === version && (contentKey === null || path.basename(entry.cachePath) === contentKey),
  );
  const scopeWithinTrusted = plugin ? path.relative(workspace, plugin.cachePath) : "..";
  if (scopeWithinTrusted === "" || scopeWithinTrusted.startsWith("..") || path.isAbsolute(scopeWithinTrusted)) return null;
  const trustedReal = await realpathIfPresent(workspace).catch(() => null);
  return trustedReal === null ? null : { trustedReal, scopeWithinTrusted };
}

async function sendAsset(res: Response, scope: VerifiedScope, subPath: string): Promise<void> {
  const handle = await openVerifiedWithinScope(scope, subPath);
  if (handle === null) {
    res.status(404).json({ error: "asset not found" });
    return;
  }
  try {
    // A directory opens as well as a file does; it is simply not something to serve.
    if (!(await handle.stat()).isFile()) {
      res.status(404).json({ error: "asset not found" });
      return;
    }
    const data = await handle.readFile();
    res.setHeader("Content-Type", runtimePluginAssetContentType(path.extname(subPath)));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(data);
  } finally {
    await handle.close();
  }
}

export function mountRuntimePluginRoutes(app: Express, plugins: readonly RuntimePlugin[], workspace: string): void {
  app.get("/api/plugins/runtime/list", (_req: Request, res: Response) => {
    res.json({ plugins: plugins.map(listed) });
  });

  app.get("/api/plugins/runtime/:pkg/:version/{*splat}", async (req: Request, res: Response) => {
    const request = runtimePluginAssetRequest(req.params);
    const scope = request === null ? null : await assetScope(plugins, workspace, request);
    if (request === null || scope === null) {
      res.status(404).json({ error: "asset not found" });
      return;
    }
    try {
      await sendAsset(res, scope, request.subPath);
    } catch (err) {
      console.error(`[plugins/runtime] asset read failed: ${request.pkg}@${request.version} ${request.subPath}`, err);
      res.status(500).json({ error: "asset read failed" });
    }
  });
}
