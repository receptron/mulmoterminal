// HTTP routes for plugins the user installed into the workspace ledger. Paths and shapes are
// MulmoClaude's (its src/config/apiRoutes.ts `plugins.runtimeList` / `plugins.runtimeAsset`):
//
//   GET /api/plugins/runtime/list                      → { plugins: [{ name, version, toolName, description, assetBase }] }
//   GET /api/plugins/runtime/:pkg/:version/{*splat}    → a file of the extracted plugin, e.g. dist/vue.js
//
// A View's own calls go to /api/plugin/<toolName>, the route every tool here is dispatched on, so
// MulmoClaude's `/api/plugins/runtime/:pkg/dispatch` is not mounted: nothing in this app would call it.
//
// The file route needs no token because the browser cannot attach one to a module import. What
// bounds it is the registry: only a (pkg, version) this server loaded resolves, and the file must
// be inside that plugin's extracted directory as it is on disk now, not only as the path reads.
import path from "path";
import type { Express, Request, Response } from "express";
import { openVerifiedWithinScope, realpathIfPresent, type VerifiedScope } from "@mulmoclaude/core/files";
import type { RuntimePlugin } from "@mulmoclaude/core/runtime-plugins";
import { runtimePluginAssetContentType, runtimePluginAssetRequest } from "./runtimePluginAssetRequest.js";

interface ListedRuntimePlugin {
  name: string;
  version: string;
  toolName: string;
  description: string;
  assetBase: string;
}

export const runtimePluginAssetBase = (plugin: Pick<RuntimePlugin, "name" | "version">): string =>
  `/api/plugins/runtime/${encodeURIComponent(plugin.name)}/${encodeURIComponent(plugin.version)}`;

const listed = (plugin: RuntimePlugin): ListedRuntimePlugin => ({
  name: plugin.name,
  version: plugin.version,
  toolName: plugin.definition.name,
  description: plugin.definition.description,
  assetBase: runtimePluginAssetBase(plugin),
});

async function assetScope(plugins: readonly RuntimePlugin[], pkg: string, version: string): Promise<VerifiedScope | null> {
  const plugin = plugins.find((entry) => entry.name === pkg && entry.version === version);
  const trustedReal = plugin ? await realpathIfPresent(plugin.cachePath).catch(() => null) : null;
  return trustedReal === null ? null : { trustedReal, scopeWithinTrusted: "" };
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

export function mountRuntimePluginRoutes(app: Express, plugins: readonly RuntimePlugin[]): void {
  app.get("/api/plugins/runtime/list", (_req: Request, res: Response) => {
    res.json({ plugins: plugins.map(listed) });
  });

  app.get("/api/plugins/runtime/:pkg/:version/{*splat}", async (req: Request, res: Response) => {
    const request = runtimePluginAssetRequest(req.params);
    const scope = request === null ? null : await assetScope(plugins, request.pkg, request.version);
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
