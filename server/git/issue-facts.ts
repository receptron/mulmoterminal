// What decides whether an issue may be worked on without asking (#4308): who wrote it, when, and whether it is open.
import { isRecord } from "../../common/isRecord.js";
import { runGh } from "./gh.js";

export interface IssueFacts {
  title: string;
  isOpen: boolean;
  isPullRequest: boolean;
  /** Its author belongs to the repository. GitHub says so; nothing in the issue's text can. */
  isFromInside: boolean;
  createdAtMs: number;
}

const INSIDE: readonly unknown[] = ["OWNER", "MEMBER", "COLLABORATOR"];

export function parseIssueFacts(stdout: string): IssueFacts | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.created_at !== "string") return null;
  const createdAtMs = Date.parse(parsed.created_at);
  if (Number.isNaN(createdAtMs) || (parsed.state !== "open" && parsed.state !== "closed")) return null;
  return {
    title: typeof parsed.title === "string" ? parsed.title : "",
    isOpen: parsed.state === "open",
    isPullRequest: isRecord(parsed.pull_request),
    isFromInside: INSIDE.includes(parsed.author_association),
    createdAtMs,
  };
}

/** GitHub answered that there is none, or none that this login may see. */
export const NO_SUCH_ISSUE = "no-such-issue";
const GONE = /\(HTTP (?:404|410)\)/;

/** Null when gh could not say. */
export async function fetchIssueFacts(repo: string, issue: number): Promise<IssueFacts | null | typeof NO_SUCH_ISSUE> {
  const result = await runGh(["api", `repos/${repo}/issues/${issue}`]);
  if (result.ok) return parseIssueFacts(result.stdout);
  return GONE.test(result.stderr) ? NO_SUCH_ISSUE : null;
}
