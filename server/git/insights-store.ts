// The insights store on disk (#4124): one JSON file per repository under
// ~/.mulmoterminal/repo-stats/. A file that is missing, unreadable, of another shape, or naming a
// repo its filename does not reads as null, and the next sync rebuilds it from GitHub.
//
// A parsed file is kept until its mtime or size moves: the view polls while a sync runs and the
// repos list reads every store, and each of those would otherwise re-parse megabytes it already has.
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { insightsFileStem, insightsStoreSchema, isGithubRepoName, type InsightsStore } from "../../common/repoInsights.js";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { writeFileAtomic } from "../files/atomic-write.js";

export const INSIGHTS_DIR = path.join(MULMOTERMINAL_HOME, "repo-stats");
const JSON_EXTENSION = ".json";

export const insightsFilePath = (repo: string, dir: string = INSIGHTS_DIR): string => path.join(dir, `${insightsFileStem(repo)}${JSON_EXTENSION}`);

interface CachedStore {
  mtimeMs: number;
  size: number;
  store: InsightsStore | null;
}

const cache = new Map<string, CachedStore>();

/** The store a file holds, or null when it does not hold one for the repo its own name says. */
export function parseStoreFile(text: string, file: string): InsightsStore | null {
  try {
    const parsed = insightsStoreSchema.safeParse(JSON.parse(text));
    if (!parsed.success || !isGithubRepoName(parsed.data.repo)) return null;
    return insightsFileStem(parsed.data.repo) === path.basename(file, JSON_EXTENSION) ? parsed.data : null;
  } catch {
    return null;
  }
}

async function readStoreFile(file: string): Promise<InsightsStore | null> {
  try {
    const { mtimeMs, size } = await stat(file);
    const cached = cache.get(file);
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) return cached.store;
    const store = parseStoreFile(await readFile(file, "utf8"), file);
    cache.set(file, { mtimeMs, size, store });
    return store;
  } catch {
    cache.delete(file);
    return null;
  }
}

export const readInsightsStore = (repo: string, dir: string = INSIGHTS_DIR): Promise<InsightsStore | null> =>
  isGithubRepoName(repo) ? readStoreFile(insightsFilePath(repo, dir)) : Promise.resolve(null);

export async function writeInsightsStore(store: InsightsStore, dir: string = INSIGHTS_DIR): Promise<void> {
  if (!isGithubRepoName(store.repo)) throw new Error(`not a GitHub owner/repo: ${store.repo}`);
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(insightsFilePath(store.repo, dir), JSON.stringify(store));
}

/** The repos that have a store, as each file names itself. Empty when the directory does not exist. */
export async function storedInsightsRepos(dir: string = INSIGHTS_DIR): Promise<string[]> {
  const names = await readdir(dir).catch((): string[] => []);
  const stores = await Promise.all(names.filter((name) => name.endsWith(JSON_EXTENSION)).map((name) => readStoreFile(path.join(dir, name))));
  return stores.flatMap((store) => (store ? [store.repo] : []));
}
