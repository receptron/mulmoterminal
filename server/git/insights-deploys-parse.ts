// Pure: reading deploy dates out of what npm and GitHub answer (#4124). The fetching is
// insights-deploys.ts. Every date leaves here as a UTC ISO string: Git dates carry the author's
// offset, and a month is taken from the text of the date.
import { z } from "zod";
import { isRecord } from "../../common/isRecord.js";
import { publishableNameOf } from "../npm/npm-package-name.js";
import { repositoryIdOf } from "../npm/npm-repository.js";
import { GITHUB_HOST } from "./forge-host.js";

const offsetTimestamp = z.iso.datetime({ offset: true });

/** An ISO-8601 instant, with `Z` or a numeric offset, as UTC; null for anything else. */
export const utcInstant = (value: unknown): string | null =>
  offsetTimestamp.safeParse(value).success && typeof value === "string" ? new Date(value).toISOString() : null;

/** The name a package.json at the repository's root is published under, or null. */
export function publishedNameOf(packageJsonText: string): string | null {
  try {
    return publishableNameOf(JSON.parse(packageJsonText));
  } catch {
    return null;
  }
}

// Keys of a packument's `time` that are not versions; `unpublished` holds an object.
const NOT_VERSIONS: ReadonlySet<string> = new Set(["created", "modified", "unpublished"]);

/** What a packument says of this repository's publishes: their dates, that the package is not
 *  this repository's (so another source is asked), or that its history cannot be read. */
export type NpmHistory = { dates: string[] } | { foreign: true } | { unreadable: string };

/** A name alone could be a stranger's package, so only one naming `repo` counts. A package of this
 *  repository whose publish history does not read is a failure, not an absence: falling through
 *  would recount its deploys from another source. */
export function npmHistoryOf(packument: unknown, repo: string): NpmHistory {
  if (!isRecord(packument) || repositoryIdOf(packument.repository) !== `${GITHUB_HOST}/${repo}`.toLowerCase()) return { foreign: true };
  const versions = isRecord(packument.versions) ? Object.keys(packument.versions) : [];
  const time = isRecord(packument.time) ? packument.time : {};
  const entries = Object.entries(time).filter(([key]) => !NOT_VERSIONS.has(key));
  const dates = entries.map(([, at]) => utcInstant(at));
  const readable = dates.filter((at): at is string => at !== null);
  if (readable.length < dates.length || versions.some((version) => utcInstant(time[version]) === null)) {
    return { unreadable: `the npm registry's publish times for ${repo} could not be read` };
  }
  return { dates: readable };
}

const jsonLines = (stdout: string): unknown[] | null => {
  try {
    return stdout
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line): unknown => JSON.parse(line));
  } catch {
    return null;
  }
};

/** The publish dates of the non-draft releases, one `{draft, published_at}` per line; null when a
 *  line does not read, or a published release has no date. */
export function releaseDatesOf(stdout: string): string[] | null {
  const releases = jsonLines(stdout);
  if (releases === null || !releases.every(isRecord)) return null;
  const published = releases.filter((release) => release.draft !== true);
  const dates = published.map((release) => utcInstant(release.published_at));
  return dates.every((at): at is string => at !== null) ? dates : null;
}

/** An annotated tag is dated by its tagger, a lightweight one by its commit; a tag on a tree or a
 *  blob has no date. */
export function tagDateOf(target: unknown): string | null {
  if (!isRecord(target)) return null;
  if (target.__typename === "Tag") {
    const tagged = isRecord(target.tagger) ? utcInstant(target.tagger.date) : null;
    return tagged ?? (isRecord(target.target) ? utcInstant(target.target.committedDate) : null);
  }
  return target.__typename === "Commit" ? utcInstant(target.committedDate) : null;
}

/** The dates of the tags, one ref target per line; null when a line does not read. */
export function tagDatesOf(stdout: string): string[] | null {
  const targets = jsonLines(stdout);
  return targets === null ? null : targets.map(tagDateOf).filter((at): at is string => at !== null);
}
