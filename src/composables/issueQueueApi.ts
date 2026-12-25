// The user's own word on an issue held for them (#4308).
import { revisionOf, type IssueDecision, type QueuedIssue, type SaidOfIssue } from "../../common/issueQueue";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** False when it was refused, or nothing says that it went through. */
export async function decideIssue(act: IssueDecision, item: QueuedIssue): Promise<boolean> {
  const said: SaidOfIssue = { repo: item.repo, issue: item.issue, revision: revisionOf(item) };
  try {
    const res = await fetchWithTimeout(`/api/issue-queue/${act}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(said),
    });
    return res.ok;
  } catch {
    return false;
  }
}
