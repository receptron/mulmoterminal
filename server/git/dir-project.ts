// Which project a directory belongs to: clones and worktrees of one repository are one project.
import path from "node:path";
import type { ProjectRepo } from "../../common/dirProject.js";
import { repoForDir, type DirRepo } from "./forge-support.js";
import { sharedGitDir } from "./worktree-identity.js";

// A directory's remote almost never changes, and the overview is read every few seconds.
const REPO_TTL_MS = 10 * 60_000;
const repos = new Map<string, { atMs: number; repo: Promise<ProjectRepo | null> }>();

// A remote on a forge this app cannot act on still says which repository it is, but not whether that server
// tells two spellings apart, so there each spelling is its own.
function projectRepoOf(found: DirRepo | null): ProjectRepo | null {
  if (!found) return null;
  if (found.repo !== null) return { key: found.repo.toLowerCase(), name: found.repo };
  const name = `${found.forge.host}/${found.forge.path}`;
  return { key: name, name };
}

export function forgetExpiredRepos(nowMs: number): void {
  repos.forEach(({ atMs }, dir) => {
    if (nowMs - atMs >= REPO_TTL_MS) repos.delete(dir);
  });
}

/** The repository its remote names, or null. */
export function repoOfDir(dir: string): Promise<ProjectRepo | null> {
  const nowMs = Date.now();
  const known = repos.get(dir);
  if (known) return known.repo;
  const repo = repoForDir(dir).then(projectRepoOf, () => null);
  repos.set(dir, { atMs: nowMs, repo });
  return repo;
}

/** With no remote, the clone whose git directory its worktrees share; outside git, the directory itself. */
export async function projectOfDir(dir: string): Promise<ProjectRepo> {
  forgetExpiredRepos(Date.now());
  const repo = await repoOfDir(dir);
  if (repo) return repo;
  const gitDir = await sharedGitDir(dir);
  const home = gitDir && path.basename(gitDir) === ".git" ? path.dirname(gitDir) : (gitDir ?? dir);
  return { key: home, name: home };
}
