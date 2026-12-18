// Which repositories the insights view may read (#4124), pure. The same set the GitHub view shows —
// configured GitHub repos, then the GitHub repos a terminal is open in — plus any repo that already
// has a store, so a repo stays viewable after the terminal in it closes. A request names a repo;
// only this list decides whether it may, and only a plain `owner/repo` is ever on it.
import { repoIdentity } from "../../common/repoEntry.js";
import { isGithubRepoName } from "../../common/repoInsights.js";
import { projectPath } from "./forge-host.js";
import { isSupported, repoSupport } from "./forge-support.js";
import { unconfiguredRepos } from "./board-repos.js";

const githubProject = (entry: string): string[] => {
  const support = repoSupport(entry);
  const project = isSupported(support) && support.forge.kind === "github" ? projectPath(support.forge) : null;
  return project === null ? [] : [project];
};

/** Each repo once, by the first spelling met, in the order given. */
const distinct = (repos: readonly string[]): string[] => {
  const seen = new Map<string, string>();
  repos.forEach((repo) => {
    if (!seen.has(repoIdentity(repo))) seen.set(repoIdentity(repo), repo);
  });
  return [...seen.values()];
};

export function insightsRepos(configured: readonly string[], cellRepos: readonly string[], storedRepos: readonly string[]): string[] {
  const configuredGithub = configured.flatMap(githubProject);
  return distinct([...configuredGithub, ...unconfiguredRepos(configuredGithub, cellRepos), ...storedRepos]).filter(isGithubRepoName);
}

/** The allowed spelling of `requested`, or null when it is not one of `allowed`. */
export const allowedInsightsRepo = (requested: unknown, allowed: readonly string[]): string | null =>
  typeof requested === "string" ? (allowed.find((repo) => repoIdentity(repo) === repoIdentity(requested)) ?? null) : null;
