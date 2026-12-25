// What decides whether an issue may be worked on without asking (#4308): who wrote it, when, and whether it is open.
import { isRecord } from "../../common/isRecord.js";
import { GITHUB_HOST } from "./forge-host.js";
import { runGh } from "./gh.js";

export interface IssueFacts {
  title: string;
  isOpen: boolean;
  isPullRequest: boolean;
  /** Its author belongs to the repository. GitHub says so; nothing in the issue's text can. */
  isFromInside: boolean;
  createdAtMs: number;
  /** The repository it is in by now, when that is not the one asked for. */
  movedTo: string | null;
}

const INSIDE: readonly unknown[] = ["OWNER", "MEMBER", "COLLABORATOR"];

/** GitHub answered that there is none, or none that this login may see. */
export const NO_SUCH_ISSUE = "no-such-issue";

const repoIn = (url: unknown): string | null => (typeof url === "string" ? (/\/repos\/([^/]+\/[^/]+)$/.exec(url)?.[1] ?? null) : null);

/** What was asked for is `issue` of `repo`: one that was moved to another repository is answered as what it is there. */
export function parseIssueFacts(stdout: string, issue: number, repo: string): IssueFacts | null | typeof NO_SUCH_ISSUE {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.created_at !== "string") return null;
  if (parsed.number !== issue) return NO_SUCH_ISSUE;
  const createdAtMs = Date.parse(parsed.created_at);
  if (Number.isNaN(createdAtMs) || (parsed.state !== "open" && parsed.state !== "closed")) return null;
  const isIn = repoIn(parsed.repository_url);
  return {
    title: typeof parsed.title === "string" ? parsed.title : "",
    isOpen: parsed.state === "open",
    isPullRequest: isRecord(parsed.pull_request),
    isFromInside: INSIDE.includes(parsed.author_association),
    createdAtMs,
    movedTo: isIn === null || isIn.toLowerCase() === repo.toLowerCase() ? null : isIn,
  };
}

const GONE = /\(HTTP (?:404|410)\)/;

/** Null when gh could not say. */
export async function fetchIssueFacts(repo: string, issue: number): Promise<IssueFacts | null | typeof NO_SUCH_ISSUE> {
  const result = await runGh(["api", "--hostname", GITHUB_HOST, `repos/${repo}/issues/${issue}`]);
  if (result.ok) return parseIssueFacts(result.stdout, issue, repo);
  return GONE.test(result.stderr) ? NO_SUCH_ISSUE : null;
}
