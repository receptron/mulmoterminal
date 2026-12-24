// The user's own word on an issue held for them (#4308).
import type { IssueDecision, QueuedIssue } from "../../common/issueQueue";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** False when it was refused, or nothing says that it went through. */
export async function decideIssue(act: IssueDecision, { repo, issue }: Pick<QueuedIssue, "repo" | "issue">): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`/api/issue-queue/${act}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo, issue }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
