// The development-insights view's API (#4124). The query names a repo; the server's own state —
// configured repos, repos a terminal is open in, repos already stored — decides it may be read.
import type { Express, Response } from "express";
import type { InsightsReport, InsightsReposResponse, InsightsResponse, InsightsStore, InsightsSyncStatus } from "../../common/repoInsights.js";
import { buildInsightsReport, monthOf } from "../../common/repoInsightsReport.js";
import { allowedInsightsRepo, insightsRepos } from "../git/insights-repos.js";
import { isRecord } from "../../common/isRecord.js";

export interface InsightsRouteDeps {
  configuredRepos: () => readonly string[];
  cellRepos: () => Promise<string[]>;
  storedRepos: () => Promise<string[]>;
  readStore: (repo: string) => Promise<InsightsStore | null>;
  startSync: (repo: string) => Promise<InsightsSyncStatus>;
  syncStatus: (repo: string) => InsightsSyncStatus;
  now: () => Date;
}

// Only the terminals are best effort: a cell whose directory is gone is no reason to fail. A store
// directory that cannot be listed is reported, or its repos would read as never stored.
const cellReposOrNone = (deps: InsightsRouteDeps): Promise<string[]> => deps.cellRepos().catch((): string[] => []);

const allowedRepos = async (deps: InsightsRouteDeps): Promise<string[]> => {
  const [cells, stored] = await Promise.all([cellReposOrNone(deps), deps.storedRepos()]);
  return insightsRepos(deps.configuredRepos(), cells, stored);
};

/** The requested repo as the server names it, or null. Configured and stored repos are tried before
 *  the open terminals, since finding those runs git in every cell's directory on every poll. */
export async function allowedRepo(requested: unknown, deps: InsightsRouteDeps): Promise<string | null> {
  const configured = allowedInsightsRepo(requested, insightsRepos(deps.configuredRepos(), [], []));
  if (configured !== null) return configured;
  const stored = await deps.storedRepos();
  const fromStore = allowedInsightsRepo(requested, insightsRepos([], [], stored));
  if (fromStore !== null) return fromStore;
  return allowedInsightsRepo(requested, insightsRepos(deps.configuredRepos(), await cellReposOrNone(deps), stored));
}

// One unreadable store must not hide the rest of the list; opening it reports why it cannot be read.
const syncedAtOrNull = async (repo: string, deps: InsightsRouteDeps): Promise<string | null> =>
  deps.readStore(repo).then(
    (store) => store?.syncedAt ?? null,
    (): null => null,
  );

const notAllowed = (res: Response, requested: unknown): void => {
  if (typeof requested !== "string" || requested === "") res.status(400).json({ error: "repo (owner/repo) is required" });
  else res.status(404).json({ error: `${requested} is not a configured GitHub repository, one a terminal is open in, or one already stored` });
};

// The store reader hands back the same object until the file changes, so a report is built once
// per file and month rather than on every poll.
const reports = new WeakMap<InsightsStore, { month: string; report: InsightsReport }>();

function reportOf(store: InsightsStore, now: Date): InsightsReport {
  const month = monthOf(now.toISOString());
  const cached = reports.get(store);
  if (cached && cached.month === month) return cached.report;
  const report = buildInsightsReport(store, now);
  reports.set(store, { month, report });
  return report;
}

/** The report with the status sampled BEFORE the read: a sync that finishes during the read would
 *  otherwise be reported idle beside the file as it was, and the view would stop polling on it. */
export async function insightsBody(repo: string, deps: InsightsRouteDeps): Promise<InsightsResponse> {
  const before = deps.syncStatus(repo);
  const store = await deps.readStore(repo);
  const sync = before.state === "syncing" ? before : deps.syncStatus(repo);
  return { repo, report: store ? reportOf(store, deps.now()) : null, sync };
}

const sendError = (res: Response, err: unknown): void => {
  res.status(500).json({ error: String(err) });
};

export function mountInsightsRoutes(app: Express, deps: InsightsRouteDeps): void {
  app.get("/api/github/insights/repos", async (_req, res) => {
    try {
      const repos = await allowedRepos(deps);
      const synced = await Promise.all(repos.map((repo) => syncedAtOrNull(repo, deps)));
      const body: InsightsReposResponse = { repos: repos.map((repo, index) => ({ repo, syncedAt: synced[index] ?? null })) };
      res.json(body);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/github/insights", async (req, res) => {
    try {
      const repo = await allowedRepo(req.query.repo, deps);
      if (repo === null) return notAllowed(res, req.query.repo);
      res.json(await insightsBody(repo, deps));
    } catch (err) {
      sendError(res, err);
    }
  });

  // Starts a sync and answers at once: a first full walk takes a minute or more. The view polls
  // GET until the status leaves `syncing`.
  app.post("/api/github/insights/sync", async (req, res) => {
    try {
      const requested: unknown = isRecord(req.body) ? req.body.repo : undefined;
      const repo = await allowedRepo(requested, deps);
      if (repo === null) return notAllowed(res, requested);
      void deps.startSync(repo);
      res.status(202).json({ repo, sync: deps.syncStatus(repo) });
    } catch (err) {
      sendError(res, err);
    }
  });
}
