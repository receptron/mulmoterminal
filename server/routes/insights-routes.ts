// The development-insights view's API (#4124). The query names a repo; the server's own state —
// configured repos, repos a terminal is open in, repos already stored — decides it may be read.
import type { Express, Response } from "express";
import type { InsightsReposResponse, InsightsResponse } from "../../common/repoInsights.js";
import { buildInsightsReport } from "../../common/repoInsightsReport.js";
import { allowedInsightsRepo, insightsRepos } from "../git/insights-repos.js";
import { readInsightsStore, storedInsightsRepos } from "../git/insights-store.js";
import { insightsSyncer } from "../git/insights-service.js";
import { isRecord } from "../../common/isRecord.js";

export interface InsightsRouteDeps {
  configuredRepos: () => readonly string[];
  cellRepos: () => Promise<string[]>;
}

const orNone = async (find: () => Promise<string[]>): Promise<string[]> => find().catch((): string[] => []);

const allowedRepos = async (deps: InsightsRouteDeps): Promise<string[]> => {
  const [cells, stored] = await Promise.all([orNone(deps.cellRepos), orNone(() => storedInsightsRepos())]);
  return insightsRepos(deps.configuredRepos(), cells, stored);
};

const notAllowed = (res: Response, requested: unknown): void => {
  if (typeof requested !== "string" || requested === "") res.status(400).json({ error: "repo (owner/repo) is required" });
  else res.status(404).json({ error: `${requested} is not a configured GitHub repository, one a terminal is open in, or one already stored` });
};

async function insightsBody(repo: string): Promise<InsightsResponse> {
  const store = await readInsightsStore(repo);
  return { repo, report: store ? buildInsightsReport(store) : null, sync: insightsSyncer.status(repo) };
}

export function mountInsightsRoutes(app: Express, deps: InsightsRouteDeps): void {
  app.get("/api/github/insights/repos", async (_req, res) => {
    try {
      const repos = await allowedRepos(deps);
      const stores = await Promise.all(repos.map((repo) => readInsightsStore(repo)));
      const body: InsightsReposResponse = { repos: repos.map((repo, index) => ({ repo, syncedAt: stores[index]?.syncedAt ?? null })) };
      res.json(body);
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/api/github/insights", async (req, res) => {
    try {
      const repo = allowedInsightsRepo(req.query.repo, await allowedRepos(deps));
      if (repo === null) return notAllowed(res, req.query.repo);
      res.json(await insightsBody(repo));
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // Starts a sync and answers at once: a first full walk takes a minute or more. The view polls
  // GET until the status leaves `syncing`.
  app.post("/api/github/insights/sync", async (req, res) => {
    try {
      const requested: unknown = isRecord(req.body) ? req.body.repo : undefined;
      const repo = allowedInsightsRepo(requested, await allowedRepos(deps));
      if (repo === null) return notAllowed(res, requested);
      void insightsSyncer.start(repo);
      res.status(202).json({ repo, sync: insightsSyncer.status(repo) });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });
}
