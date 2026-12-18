// The insights store on disk (#4124): one JSON file per repository under
// ~/.mulmoterminal/repo-stats/. A file that is missing, of another shape, or naming a repo its
// filename does not reads as null, and the next sync rebuilds it from GitHub. One that cannot be
// read for another reason (permissions, a directory in its place) throws, so a refresh fails visibly.
//
// Several MulmoTerminals can share one home, so a sync commits only if the file still holds the
// store it started from, checked and written under the file's lock.
//
// A parsed file is kept until its mtime or size moves: the view polls while a sync runs and the
// repos list reads every store, and each of those would otherwise re-parse megabytes it already has.
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { insightsFileStem, insightsStoreSchema, isGithubRepoName, type InsightsStore } from "../../common/repoInsights.js";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { writeFileAtomic } from "../files/atomic-write.js";
import { ConfigLockTimeout, withConfigLock } from "../config/config-lock.js";
import { hasErrnoCode } from "../errors.js";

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
  } catch (err) {
    cache.delete(file);
    if (isMissing(err)) return null;
    throw new Error(`cannot read insights store ${file}: ${String(err)}`, { cause: err });
  }
}

const isMissing = (err: unknown): boolean => hasErrnoCode(err) && err.code === "ENOENT";

export const readInsightsStore = (repo: string, dir: string = INSIGHTS_DIR): Promise<InsightsStore | null> =>
  isGithubRepoName(repo) ? readStoreFile(insightsFilePath(repo, dir)) : Promise.resolve(null);

/** Refuses what the reader would refuse, so a sync can never leave a file that reads as no store. */
export async function writeInsightsStore(store: InsightsStore, dir: string = INSIGHTS_DIR): Promise<void> {
  if (!isGithubRepoName(store.repo)) throw new Error(`not a GitHub owner/repo: ${store.repo}`);
  const checked = insightsStoreSchema.safeParse(store);
  if (!checked.success) throw new Error(`insights store for ${store.repo} does not match its schema: ${checked.error.message}`);
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(insightsFilePath(store.repo, dir), JSON.stringify(store));
}

/** What tells one written store from the next: every write moves the sync time, a mark or a count. */
export const storeRevision = (store: InsightsStore | null): string =>
  store === null
    ? "none"
    : JSON.stringify([
        store.syncedAt,
        store.issuesUpdatedThrough,
        store.prsUpdatedThrough,
        Object.keys(store.issues).length,
        Object.keys(store.pullRequests).length,
      ]);

/** Write `store` if the file still holds `base`; false, writing nothing, when another writer moved it. */
export async function commitInsightsStore(store: InsightsStore, base: InsightsStore | null, dir: string = INSIGHTS_DIR): Promise<boolean> {
  if (!isGithubRepoName(store.repo)) throw new Error(`not a GitHub owner/repo: ${store.repo}`);
  await mkdir(dir, { recursive: true });
  const file = insightsFilePath(store.repo, dir);
  try {
    return await withConfigLock(file, async () => {
      if (storeRevision(await readStoreFile(file)) !== storeRevision(base)) return false;
      await writeInsightsStore(store, dir);
      return true;
    });
  } catch (err) {
    if (err instanceof ConfigLockTimeout) throw new Error(`another MulmoTerminal is writing ${path.basename(file)}; try again`, { cause: err });
    throw err;
  }
}

/** The repos that have a store, as each file names itself. Empty when the directory does not exist. */
export async function storedInsightsRepos(dir: string = INSIGHTS_DIR): Promise<string[]> {
  const names = await readdir(dir).catch((err: unknown): string[] => {
    if (isMissing(err)) return [];
    throw new Error(`cannot list insights stores in ${dir}: ${String(err)}`, { cause: err });
  });
  const stores = await Promise.all(names.filter((name) => name.endsWith(JSON_EXTENSION)).map((name) => readStoreFile(path.join(dir, name))));
  return stores.flatMap((store) => (store ? [store.repo] : []));
}
