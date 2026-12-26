// What GitHub says of a repository's releases (#4365), in one request.
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { GITHUB_HOST } from "../git/forge-host.js";
import { runGh } from "../git/gh.js";
import type { ReleaseFacts } from "./release-rules.js";

/** The one branch a release is prepared on, so that its pull request is found whoever opened it. */
export const RELEASE_BRANCH = "mulmoterminal/release-prep";

const QUERY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    viewerPermission
    defaultBranchRef { name }
    tags: refs(refPrefix: "refs/tags/", first: 100, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) {
      nodes { name target { oid ... on Commit { committedDate } ... on Tag { target { oid ... on Commit { committedDate } } } } }
    }
    releases(first: 20, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { isPrerelease publishedAt tagCommit { oid } } }
    merged: pullRequests(states: MERGED, first: 100, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { mergedAt baseRefName mergeCommit { oid } }
    }
    prep: pullRequests(headRefName: $branch, first: 20, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { state createdAt closedAt isCrossRepository mergeCommit { oid } }
    }
  }
}`;

type Row = Record<string, unknown>;

const MAY_PUSH: readonly unknown[] = ["ADMIN", "MAINTAIN", "WRITE"];
/** `1.2.3`, `v1.2.3`, `@scope/name@1.2.3`, `name.1.2.3`; a pre-release is none. */
const VERSION_TAG = /(?:^|[^\d.]|\D\.)\d+\.\d+\.\d+$/;

const rowsOf = (connection: unknown): Row[] | null => (isRecord(connection) && isUnknownArray(connection.nodes) ? connection.nodes.filter(isRecord) : null);

const msOf = (at: unknown): number | null => {
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isNaN(ms) ? null : ms;
};

/** An annotated tag points at the commit through an object of its own. */
const commitOf = (target: unknown): Row | null => {
  if (!isRecord(target)) return null;
  return isRecord(target.target) ? target.target : target;
};

function newestTag(rows: Row[]): { name: string; atMs: number; oid: unknown } | null {
  const tags = rows.flatMap(({ name, target }) => {
    const commit = commitOf(target);
    const atMs = msOf(commit?.committedDate);
    return typeof name === "string" && VERSION_TAG.test(name) && atMs !== null ? [{ name, atMs, oid: commit?.oid }] : [];
  });
  return tags.reduce<(typeof tags)[number] | null>((newest, tag) => (newest === null || tag.atMs > newest.atMs ? tag : newest), null);
}

const oidOf = (commit: unknown): unknown => (isRecord(commit) ? commit.oid : undefined);

function newestPrep(rows: Row[], releases: Row[]): ReleaseFacts["prep"] {
  // Anybody can open one from a fork, on a branch of the same name.
  const own = rows.find(({ isCrossRepository }) => isCrossRepository === false);
  const createdAtMs = msOf(own?.createdAt);
  const state = (["OPEN", "MERGED", "CLOSED"] as const).find((known) => known === own?.state);
  if (createdAtMs === null || state === undefined) return null;
  const mergedAs = oidOf(own?.mergeCommit);
  const release = releases.find(({ tagCommit }) => mergedAs !== undefined && oidOf(tagCommit) === mergedAs);
  return { state, createdAtMs, closedAtMs: msOf(own?.closedAt), releasedAtMs: msOf(release?.publishedAt) };
}

/** Null when the answer is not whole. */
export function parseReleaseFacts(stdout: string): ReleaseFacts | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const repository = isRecord(parsed) && isRecord(parsed.data) ? parsed.data.repository : null;
  if (!isRecord(repository) || !isRecord(repository.defaultBranchRef)) return null;
  const branch = repository.defaultBranchRef.name;
  const [tags, releases, merged, prep] = [repository.tags, repository.releases, repository.merged, repository.prep].map(rowsOf);
  if (!tags || !releases || !merged || !prep) return null;
  const tag = newestTag(tags);
  // A draft has no such date.
  const published = releases.flatMap((row) => (row.isPrerelease === false ? (msOf(row.publishedAt) ?? []) : []));
  const changes = merged.filter(({ baseRefName, mergeCommit }) => baseRefName === branch && !(tag && oidOf(mergeCommit) === tag.oid));
  return {
    mayPush: MAY_PUSH.includes(repository.viewerPermission),
    tag: tag && { name: tag.name, atMs: tag.atMs },
    publishedAtMs: published.length > 0 ? Math.max(...published) : null,
    mergedAtMs: changes.flatMap(({ mergedAt }) => msOf(mergedAt) ?? []),
    prep: newestPrep(prep, releases),
  };
}

/** Null when gh could not say. */
export async function fetchReleaseFacts(repo: string): Promise<ReleaseFacts | null> {
  const [owner, name] = repo.split("/");
  const fields = ["-f", `owner=${owner}`, "-f", `name=${name}`, "-f", `branch=${RELEASE_BRANCH}`, "-f", `query=${QUERY}`];
  const result = await runGh(["api", "graphql", "--hostname", GITHUB_HOST, ...fields]);
  return result.ok ? parseReleaseFacts(result.stdout) : null;
}
