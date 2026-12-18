// Pure: reading deploy dates out of what npm and GitHub answer (#4124). The fetching is
// insights-deploys.ts.
import { isRecord } from "../../common/isRecord.js";
import { isInsightsTimestamp } from "../../common/repoInsights.js";
import { publishableNameOf } from "../npm/npm-package-name.js";
import { repositoryIdOf } from "../npm/npm-repository.js";
import { GITHUB_HOST } from "./forge-host.js";

// Keys of a packument's `time` that are not versions.
const NOT_VERSIONS: ReadonlySet<string> = new Set(["created", "modified"]);

/** The name a package.json at the repository's root is published under, or null. */
export function publishedNameOf(packageJsonText: string): string | null {
  try {
    return publishableNameOf(JSON.parse(packageJsonText));
  } catch {
    return null;
  }
}

/** When each version of a packument was published, but only when the package says it is built
 *  from `repo`: a name alone could be a stranger's package. Null when it is not this repo's. */
export function npmPublishDates(packument: unknown, repo: string): string[] | null {
  if (!isRecord(packument) || repositoryIdOf(packument.repository) !== `${GITHUB_HOST}/${repo}`.toLowerCase()) return null;
  const time = isRecord(packument.time) ? packument.time : {};
  return Object.entries(time).flatMap(([version, at]) => (!NOT_VERSIONS.has(version) && isInsightsTimestamp(at) ? [at] : []));
}

/** One timestamp per line, as the `--jq` of a release or tag listing prints them; blank and
 *  malformed lines (a draft has no date, a tag on a tree has none) are dropped. */
export const datesFromLines = (stdout: string): string[] =>
  stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(isInsightsTimestamp);
