// Settings → Installed plugins (#3642, PR3): list the workspace ledger, install a plugin in two steps,
// remove one. Installing is @mulmoclaude/core's, as in `mulmoterminal plugin add`, so both write the
// ledger MulmoClaude shares the same way.
//
// Two steps because the page must show what it is about to install before it does, as the CLI does:
// `plan` downloads and checks the package and declines at core's confirm, so nothing is installed;
// `install` downloads it again and accepts only when the plan core computes now, under the lock, is
// the one the page showed, in every field (`samePlanView`): new bytes, another tab having changed what
// is installed, or another source label in between are all refused, not installed.
//
// Nothing here loads plugins: the running server reads the ledger again when it changes
// (installedPluginWatcher.ts), and the page refreshes its list when told so.
import type { Express, Request, Response } from "express";
import {
  installRuntimePlugin,
  parseLedger,
  readLedgerForWrite,
  uninstallRuntimePlugin,
  type InstallPlan,
  type RuntimePlugin,
  type RuntimePluginInstallPaths,
} from "@mulmoclaude/core/runtime-plugins";
import { privateRepositoryHint } from "../../bin/github-token.js";
import { INSTALLED_PLUGIN_ROUTES, samePlanView } from "../../common/installedPlugins.js";
import { installedPluginRows, planView, type LoadedPluginRef } from "../infra/tools/installedPluginRows.js";
import { runtimePluginPaths } from "../infra/tools/runtime-plugins.js";
import { createLedgerLock, installRequest, planRequest, uninstallRequest, type InstallRequest, type Parsed } from "./installedPluginRequests.js";

export interface InstalledPluginRouteDeps {
  workspace: string;
  /** The installed plugins this server offers now. A live list: the ledger can be read again while it runs. */
  loaded: readonly RuntimePlugin[];
  fetch?: typeof fetch;
  /** Sent to GitHub's API by core: reaches a private repository's release. Read from the environment at start. */
  githubToken?: string | undefined;
}

const BUSY = "Another plugin is being installed or removed; try again when it finishes.";
const CHANGED = "What would be installed changed since it was checked; check it again before installing.";

interface RouteContext {
  paths: RuntimePluginInstallPaths;
  fetch: typeof fetch;
  githubToken: string | undefined;
  lock: ReturnType<typeof createLedgerLock>;
  /** Read on each request, since the list it reflects can change while the server runs. */
  loaded: () => LoadedPluginRef[];
}

function installPaths(workspace: string): RuntimePluginInstallPaths {
  const { pluginsDir, cacheDir, ledger } = runtimePluginPaths(workspace);
  return { pluginsDir, cacheDir, ledgerPath: ledger };
}

/** Runs `work` holding the ledger lock, or answers 409 when another change holds it. */
async function withLock(ctx: RouteContext, res: Response, work: () => Promise<void>): Promise<void> {
  if (!ctx.lock.acquire()) {
    res.status(409).json({ error: BUSY });
    return;
  }
  try {
    await work();
  } finally {
    ctx.lock.release();
  }
}

// The server reads GITHUB_TOKEN once, at start, so that is where it has to be set.
const failedInstall = (ctx: RouteContext, source: string, error: string): string => {
  const hint = privateRepositoryHint(source, error, ctx.githubToken !== undefined, "before starting MulmoTerminal");
  return hint === null ? error : `${error}. ${hint}`;
};

async function listLedger(ctx: RouteContext, res: Response): Promise<void> {
  const read = await readLedgerForWrite(ctx.paths.ledgerPath);
  if (!read.ok) {
    res.status(422).json({ error: read.error });
    return;
  }
  res.json({ ledgerPath: ctx.paths.ledgerPath, plugins: installedPluginRows(parseLedger(read.raw), ctx.loaded()) });
}

// Declines at confirm, so core stops before writing a package file or a ledger entry.
async function checkSource(ctx: RouteContext, source: string, res: Response): Promise<void> {
  let seen: InstallPlan | null = null;
  const confirm = (plan: InstallPlan): Promise<boolean> => ((seen = plan), Promise.resolve(false));
  const result = await installRuntimePlugin(source, { paths: ctx.paths, fetch: ctx.fetch, githubToken: ctx.githubToken, confirm });
  if (result.status === "failed") res.status(422).json({ error: failedInstall(ctx, source, result.error) });
  else if (seen === null) res.status(500).json({ error: "the install did not stop to be confirmed" });
  else res.json({ plan: planView(seen) });
}

async function installChecked(ctx: RouteContext, request: InstallRequest, res: Response): Promise<void> {
  const confirm = (plan: InstallPlan): Promise<boolean> => Promise.resolve(samePlanView(planView(plan), request.plan));
  const result = await installRuntimePlugin(request.source, { paths: ctx.paths, fetch: ctx.fetch, githubToken: ctx.githubToken, confirm });
  if (result.status === "failed") res.status(422).json({ error: failedInstall(ctx, request.source, result.error) });
  else if (result.status === "cancelled") res.status(409).json({ error: CHANGED, plan: planView(result.plan) });
  else res.json({ entry: result.entry, replaced: result.replaced });
}

async function removeNamed(ctx: RouteContext, name: string, res: Response): Promise<void> {
  const result = await uninstallRuntimePlugin(name, ctx.paths);
  if (result.status === "failed") res.status(422).json({ error: result.error });
  else if (result.status === "not-installed") res.status(404).json({ error: `${name} is not in the ledger` });
  else res.json({ removed: name });
}

/** A POST that parses its body, then runs `work` under the ledger lock. */
function lockedPost<T>(
  app: Express,
  ctx: RouteContext,
  route: string,
  parse: (body: unknown) => Parsed<T>,
  work: (value: T, res: Response) => Promise<void>,
): void {
  app.post(route, async (req: Request, res: Response) => {
    const parsed = parse(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    await withLock(ctx, res, () => work(parsed.value, res));
  });
}

export function mountRuntimePluginInstallRoutes(app: Express, deps: InstalledPluginRouteDeps): void {
  const loaded = () => deps.loaded.map((plugin) => ({ name: plugin.name, version: plugin.version, toolName: plugin.definition.name }));
  const ctx: RouteContext = {
    paths: installPaths(deps.workspace),
    fetch: deps.fetch ?? globalThis.fetch,
    githubToken: deps.githubToken,
    lock: createLedgerLock(),
    loaded,
  };
  app.get(INSTALLED_PLUGIN_ROUTES.ledger, (_req: Request, res: Response) => listLedger(ctx, res));
  lockedPost(app, ctx, INSTALLED_PLUGIN_ROUTES.plan, planRequest, ({ source }, res) => checkSource(ctx, source, res));
  lockedPost(app, ctx, INSTALLED_PLUGIN_ROUTES.install, installRequest, (request, res) => installChecked(ctx, request, res));
  lockedPost(app, ctx, INSTALLED_PLUGIN_ROUTES.uninstall, uninstallRequest, ({ name }, res) => removeNamed(ctx, name, res));
}
