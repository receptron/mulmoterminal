// What decides whether an issue may be worked on without asking (#4308): who wrote it, when, and whether it is open.
import { isRecord } from "../../common/isRecord.js";
import { isIssueNumber } from "../../common/prPhase.js";
import { GITHUB_HOST } from "./forge-host.js";
import { runGh } from "./gh.js";

export interface IssueFacts {
  title: string;
  isOpen: boolean;
  isPullRequest: boolean;
  /** Its author belongs to the repository. GitHub says so; nothing in the issue's text can. */
  isFromInside: boolean;
  createdAtMs: number;
  /** As "owner/name#7" where it is by now, when that is another repository. */
  movedTo: string | null;
  /** It has another number there, so its old one is not its name any more. */
  isRenumbered: boolean;
}

const INSIDE: readonly unknown[] = ["OWNER", "MEMBER", "COLLABORATOR"];

/** GitHub answered that there is none, or none that this login may see. */
export const NO_SUCH_ISSUE = "no-such-issue";

const repoIn = (url: unknown): string | null => (typeof url === "string" ? (/\/repos\/([^/]+\/[^/]+)$/.exec(url)?.[1] ?? null) : null);

/** One that was moved is answered as what it is where it went. */
export function parseIssueFacts(stdout: string, issue: number, repo: string): IssueFacts | null | typeof NO_SUCH_ISSUE {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.created_at !== "string") return null;
  const isIn = repoIn(parsed.repository_url);
  const isMoved = isIn !== null && isIn.toLowerCase() !== repo.toLowerCase();
  if (!isIssueNumber(parsed.number) || (parsed.number !== issue && !isMoved)) return NO_SUCH_ISSUE;
  const createdAtMs = Date.parse(parsed.created_at);
  if (Number.isNaN(createdAtMs) || (parsed.state !== "open" && parsed.state !== "closed")) return null;
  return {
    title: typeof parsed.title === "string" ? parsed.title : "",
    isOpen: parsed.state === "open",
    isPullRequest: isRecord(parsed.pull_request),
    isFromInside: INSIDE.includes(parsed.author_association),
    createdAtMs,
    movedTo: isMoved ? `${isIn}#${parsed.number}` : null,
    isRenumbered: parsed.number !== issue,
  };
}

const GONE = /\(HTTP (?:404|410)\)/;

/** Null when gh could not say. */
export async function fetchIssueFacts(repo: string, issue: number): Promise<IssueFacts | null | typeof NO_SUCH_ISSUE> {
  const result = await runGh(["api", "--hostname", GITHUB_HOST, `repos/${repo}/issues/${issue}`]);
  if (result.ok) return parseIssueFacts(result.stdout, issue, repo);
  return GONE.test(result.stderr) ? NO_SUCH_ISSUE : null;
}
