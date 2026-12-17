// The insights store on disk (#4124): one JSON file per repository under
// ~/.mulmoterminal/repo-stats/. A file that is missing, unreadable or of another shape reads as
// null, and the next sync rebuilds it from GitHub, which holds the authoritative copy.
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { insightsFileStem, insightsStoreSchema, type InsightsStore } from "../../common/repoInsights.js";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { writeFileAtomic } from "../files/atomic-write.js";

export const INSIGHTS_DIR = path.join(MULMOTERMINAL_HOME, "repo-stats");
const JSON_EXTENSION = ".json";

export const insightsFilePath = (repo: string, dir: string = INSIGHTS_DIR): string => path.join(dir, `${insightsFileStem(repo)}${JSON_EXTENSION}`);

async function readStoreFile(file: string): Promise<InsightsStore | null> {
  try {
    const parsed = insightsStoreSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const readInsightsStore = (repo: string, dir: string = INSIGHTS_DIR): Promise<InsightsStore | null> => readStoreFile(insightsFilePath(repo, dir));

export async function writeInsightsStore(store: InsightsStore, dir: string = INSIGHTS_DIR): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFileAtomic(insightsFilePath(store.repo, dir), JSON.stringify(store));
}

/** The repos that have a store, as each file names itself. Empty when the directory does not exist. */
export async function storedInsightsRepos(dir: string = INSIGHTS_DIR): Promise<string[]> {
  const names = await readdir(dir).catch((): string[] => []);
  const stores = await Promise.all(names.filter((name) => name.endsWith(JSON_EXTENSION)).map((name) => readStoreFile(path.join(dir, name))));
  return stores.flatMap((store) => (store ? [store.repo] : []));
}
