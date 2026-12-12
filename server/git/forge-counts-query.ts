// How to ask a forge for a repository's open issue and pull request counts, and how to read the
// answer. Pure: the CLI call itself is forge-counts.ts's.
//
// One GraphQL query per repository answers both numbers. The list commands the board uses cannot:
// they are capped (ISSUE_LIMIT, PR_LIMIT), so a repository past the cap would read as the cap.
import { isForgeCounts, type ForgeCounts } from "../../common/forgeCounts.js";
import { isRecord } from "../../common/isRecord.js";
import { projectPath, type RemoteForge } from "./forge-host.js";

export interface CountsCall {
  cli: "gh" | "glab";
  args: string[];
}

// GitHub's `issues` connection holds issues only; pull requests are their own connection.
const GITHUB_QUERY =
  "query($owner:String!,$name:String!){repository(owner:$owner,name:$name){issues(states:OPEN){totalCount} pullRequests(states:OPEN){totalCount}}}";
const GITLAB_QUERY = "query($path:ID!){project(fullPath:$path){issues(state:opened){count} mergeRequests(state:opened){count}}}";

// `-f` (raw) rather than `-F`: the typed flag would turn a repository named `true` or `123` into a
// boolean or a number, which the String!/ID! variables then refuse.
const graphqlArgs = (host: string, query: string, variables: readonly (readonly [string, string])[]): string[] => [
  "api",
  "graphql",
  "--hostname",
  host,
  "-f",
  `query=${query}`,
  ...variables.flatMap(([name, value]) => ["-f", `${name}=${value}`]),
];

/** The CLI call that counts this repository's open items, or null for a forge we cannot ask. */
export function countsCallFor(forge: RemoteForge): CountsCall | null {
  const project = projectPath(forge);
  if (!project) return null;
  if (forge.kind === "gitlab") return { cli: "glab", args: graphqlArgs(forge.host, GITLAB_QUERY, [["path", project]]) };
  if (forge.kind !== "github") return null;
  const [owner, name] = project.split("/");
  if (!owner || !name) return null;
  return {
    cli: "gh",
    args: graphqlArgs(forge.host, GITHUB_QUERY, [
      ["owner", owner],
      ["name", name],
    ]),
  };
}

const parseJson = (stdout: string): unknown => {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
};

const field = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((current, key) => (isRecord(current) ? current[key] : undefined), value);

const countsOrNull = (issues: unknown, pullRequests: unknown): ForgeCounts | null => {
  const counts = { issues, pullRequests };
  return isForgeCounts(counts) ? counts : null;
};

/** GitHub's answer, or null for anything that is not a repository with both totals. */
export function parseGithubCounts(stdout: string): ForgeCounts | null {
  const repository = field(parseJson(stdout), "data", "repository");
  return countsOrNull(field(repository, "issues", "totalCount"), field(repository, "pullRequests", "totalCount"));
}

/** GitLab's answer. An unknown or private project is `project: null` with exit 0, so null here too. */
export function parseGitlabCounts(stdout: string): ForgeCounts | null {
  const project = field(parseJson(stdout), "data", "project");
  return countsOrNull(field(project, "issues", "count"), field(project, "mergeRequests", "count"));
}

export const parseCounts = (cli: CountsCall["cli"], stdout: string): ForgeCounts | null =>
  cli === "gh" ? parseGithubCounts(stdout) : parseGitlabCounts(stdout);
