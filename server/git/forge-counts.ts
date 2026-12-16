// POST /api/forge-counts { path } -> { counts: { issues, pullRequests } | null, repo: string | null } — the
// open issue and pull request counts shown beside a cell's path, and the web URL of the repository they
// were counted for: the page resolved the remote separately, and must not pair these with other links.
//
// Cached per REPOSITORY, briefly: the page already polls once per repository, so this only collapses
// bursts — several tabs, a reload — and a missing `gh` asked about by all of them at once. It is
// shorter than the page's poll so a poll is never answered with the previous poll's numbers.
import type { Express, Request } from "express";
import type { ForgeCounts } from "../../common/forgeCounts.js";
import { resolveDirRequest } from "../files/dirRequest.js";
import { projectPath, type RemoteForge } from "./forge-host.js";
import { resolveRemoteForge } from "./gitRemote.js";
import { runGh, type GhResult } from "./gh.js";
import { runGlab } from "./glab.js";
import { countsCallFor, parseCounts, type CountsCall } from "./forge-counts-query.js";
import { createTtlCache } from "./ttl-cache.js";

export const FORGE_COUNTS_TTL_MS = 60_000;

export interface ForgeCountsDeps {
  run: (cli: CountsCall["cli"], args: string[]) => Promise<GhResult>;
  now: () => number;
}

const defaultDeps: ForgeCountsDeps = {
  run: (cli, args) => (cli === "gh" ? runGh(args) : runGlab(args)),
  now: Date.now,
};

export type ForgeCountsReader = (forge: RemoteForge) => Promise<ForgeCounts | null>;

// The cache holds `{ counts }` rather than the counts, so a cached failure (null) is a hit.
export function createForgeCountsReader(deps: ForgeCountsDeps = defaultDeps): ForgeCountsReader {
  const cache = createTtlCache<{ counts: ForgeCounts | null }>();
  const inFlight = new Map<string, Promise<ForgeCounts | null>>();

  async function lookup(key: string, call: CountsCall): Promise<ForgeCounts | null> {
    try {
      const result = await deps.run(call.cli, call.args);
      const counts = result.ok ? parseCounts(call.cli, result.stdout) : null;
      cache.set(key, { counts }, deps.now);
      return counts;
    } finally {
      inFlight.delete(key);
    }
  }

  return async (forge) => {
    const call = countsCallFor(forge);
    if (!call) return null;
    const key = `${forge.host}/${projectPath(forge) ?? forge.path}`;
    const cached = cache.get(key, deps.now, FORGE_COUNTS_TTL_MS);
    if (cached) return cached.counts;
    const pending = inFlight.get(key) ?? lookup(key, call);
    inFlight.set(key, pending);
    return pending;
  };
}

interface ForgeCountsRouteOptions {
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  readCounts?: ForgeCountsReader;
  forgeOfDir?: (dir: string) => Promise<RemoteForge | null>;
}

export function mountForgeCountsRoute(
  app: Express,
  { isAllowedOrigin, readCounts = createForgeCountsReader(), forgeOfDir = resolveRemoteForge }: ForgeCountsRouteOptions,
) {
  app.post("/api/forge-counts", async (req: Request, res) => {
    const dir = resolveDirRequest(req, res, isAllowedOrigin);
    if (!dir) return;
    try {
      const forge = await forgeOfDir(dir);
      res.json({ counts: forge ? await readCounts(forge) : null, repo: forge?.webUrl ?? null });
    } catch {
      res.json({ counts: null, repo: null });
    }
  });
}
