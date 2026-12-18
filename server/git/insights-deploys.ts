// A repository's deploys (#4124), read whole on every sync: npm publishes when the repository's
// package.json names a public package built from it, else its GitHub releases, else its tags.
// Each source is a handful of requests, so nothing incremental is kept.
import type { InsightsDeploys } from "../../common/repoInsights.js";
import { fetchBounded, jsonBody, type Fetch } from "../backends/dataSources/fetchBounded.js";
import { packumentUrlOf } from "../npm/npm-package-name.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { GITHUB_HOST } from "./forge-host.js";
import { npmHistoryOf, publishedNameOf, releaseDatesOf, tagDatesOf } from "./insights-deploys-parse.js";
import { spawnCollect } from "./spawn-collect.js";

const GH_TIMEOUT_MS = 90_000;
const NPM_TIMEOUT_MS = 30_000;
// A packument carries every version's manifest and README; a long-lived package's runs to tens of MB.
const PACKUMENT_MAX_BYTES = 64 * 1024 * 1024;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const STDERR_LIMIT = 300;
const NOT_FOUND = "(HTTP 404)";

export type DeploysResult = { ok: true; deploys: InsightsDeploys } | { ok: false; error: string };

/** What a source answered: dates, nothing of that kind (so the next source is asked), or a failure. */
export type SourceAnswer = { found: string[] } | { absent: true } | { error: string };

export interface DeploySources {
  /** The root package.json's text, or null when the repository has none. */
  packageJson: (repo: string) => Promise<{ text: string | null } | { error: string }>;
  npm: (name: string, repo: string) => Promise<SourceAnswer>;
  releases: (repo: string) => Promise<SourceAnswer>;
  tags: (repo: string) => Promise<SourceAnswer>;
}

const gh = (args: string[]) => spawnCollect("gh", args, { errorStderr: GH_MISSING_STDERR, timeoutMs: GH_TIMEOUT_MS });

const ghError = (stderr: string, what: string): string => (stderr.trim() || `gh could not read ${what}`).slice(0, STDERR_LIMIT);

// The raw media type, because the default answer carries no content for a file over 1 MB.
const RAW_CONTENT = "Accept: application/vnd.github.raw+json";

export async function packageJsonOf(repo: string): Promise<{ text: string | null } | { error: string }> {
  const run = await gh(["api", "--hostname", GITHUB_HOST, "-H", RAW_CONTENT, `repos/${repo}/contents/package.json`]);
  if (!run.ok) return run.stderr.includes(NOT_FOUND) ? { text: null } : { error: ghError(run.stderr, `the package.json of ${repo}`) };
  return { text: run.stdout };
}

// A redirect is refused: the answer must come from the registry that was asked.
const fetchNoRedirect: Fetch = (url, init) => fetch(url, { ...init, redirect: "error" });

export async function npmDates(name: string, repo: string, fetchImpl: Fetch = fetchNoRedirect): Promise<SourceAnswer> {
  const fetched = await fetchBounded(packumentUrlOf(name), fetchImpl, { label: "the npm registry", timeoutMs: NPM_TIMEOUT_MS, maxBytes: PACKUMENT_MAX_BYTES });
  if (!fetched.ok) return { error: fetched.error };
  if (fetched.value.status === HTTP_NOT_FOUND) return { absent: true };
  if (fetched.value.status !== HTTP_OK) return { error: `the npm registry answered ${String(fetched.value.status)} for ${name}` };
  const parsed = jsonBody(fetched.value, "the npm registry");
  if (!parsed.ok) return { error: parsed.error };
  const history = npmHistoryOf(parsed.value, repo);
  if ("unreadable" in history) return { error: history.unreadable };
  return "foreign" in history || history.dates.length === 0 ? { absent: true } : { found: history.dates };
}

const listed = async (args: string[], what: string, parse: (stdout: string) => string[] | null): Promise<SourceAnswer> => {
  const run = await gh(args);
  if (!run.ok) return { error: ghError(run.stderr, what) };
  const dates = parse(run.stdout);
  if (dates === null) return { error: `gh returned ${what} in an unexpected shape` };
  return dates.length === 0 ? { absent: true } : { found: dates };
};

// One `{draft, published_at}` per line; which releases count is decided in releaseDatesOf.
export const releaseArgs = (repo: string): string[] => [
  "api",
  "--hostname",
  GITHUB_HOST,
  "--paginate",
  `repos/${repo}/releases?per_page=100`,
  "--jq",
  ".[] | {draft, published_at} | tojson",
];

export const releaseDates = (repo: string): Promise<SourceAnswer> => listed(releaseArgs(repo), `the releases of ${repo}`, releaseDatesOf);

// Each tag's target as one JSON line; which date counts is decided in tagDateOf.
const TAGS_QUERY = [
  "query($owner:String!,$name:String!,$endCursor:String){repository(owner:$owner,name:$name){",
  'refs(refPrefix:"refs/tags/",first:100,after:$endCursor){pageInfo{hasNextPage endCursor}',
  "nodes{target{__typename ... on Commit{committedDate} ... on Tag{tagger{date} target{... on Commit{committedDate}}}}}}}}",
].join("");

export function tagArgs(repo: string): string[] {
  const [owner = "", name = ""] = repo.split("/");
  const fields = ["-f", `owner=${owner}`, "-f", `name=${name}`, "-f", `query=${TAGS_QUERY}`];
  return ["api", "graphql", "--hostname", GITHUB_HOST, "--paginate", ...fields, "--jq", ".data.repository.refs.nodes[].target | tojson"];
}

export const tagDates = (repo: string): Promise<SourceAnswer> => listed(tagArgs(repo), `the tags of ${repo}`, tagDatesOf);

export const githubDeploySources: DeploySources = {
  packageJson: packageJsonOf,
  npm: (name, repo) => npmDates(name, repo),
  releases: releaseDates,
  tags: tagDates,
};

const deploysOf = (source: InsightsDeploys["source"], name: string | null, at: string[]): DeploysResult => ({ ok: true, deploys: { source, name, at } });

async function npmAnswer(repo: string, sources: DeploySources): Promise<{ name: string; answer: SourceAnswer } | { error: string } | null> {
  const pkg = await sources.packageJson(repo);
  if ("error" in pkg) return pkg;
  const name = pkg.text === null ? null : publishedNameOf(pkg.text);
  return name === null ? null : { name, answer: await sources.npm(name, repo) };
}

/** The first source the repository has. A source that FAILS stops the chain rather than falling
 *  through, so a registry outage does not quietly recount a package's deploys as its tags. */
export async function readDeploys(repo: string, sources: DeploySources = githubDeploySources): Promise<DeploysResult> {
  const npm = await npmAnswer(repo, sources);
  if (npm && "error" in npm) return { ok: false, error: npm.error };
  if (npm && "error" in npm.answer) return { ok: false, error: npm.answer.error };
  if (npm && "found" in npm.answer) return deploysOf("npm", npm.name, npm.answer.found);
  const releases = await sources.releases(repo);
  if ("error" in releases) return { ok: false, error: releases.error };
  if ("found" in releases) return deploysOf("releases", null, releases.found);
  const tags = await sources.tags(repo);
  if ("error" in tags) return { ok: false, error: tags.error };
  return "found" in tags ? deploysOf("tags", null, tags.found) : deploysOf("none", null, []);
}
