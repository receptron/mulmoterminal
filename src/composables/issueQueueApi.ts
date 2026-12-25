// The user's own word on an issue held for them (#4308).
import { revisionOf, type IssueDecision, type QueuedIssue, type SaidOfIssue } from "../../common/issueQueue";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** `unsure` when no answer, or none that says whether it was saved, came back. */
export type DecisionResult = "saved" | "refused" | "unsure";

const CLIENT_ERROR = 400;
const SERVER_ERROR = 500;

export async function decideIssue(act: IssueDecision, item: QueuedIssue): Promise<DecisionResult> {
  const said: SaidOfIssue = { repo: item.repo, issue: item.issue, revision: revisionOf(item) };
  try {
    const res = await fetchWithTimeout(`/api/issue-queue/${act}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(said),
    });
    if (res.ok) return "saved";
    return res.status >= CLIENT_ERROR && res.status < SERVER_ERROR ? "refused" : "unsure";
  } catch {
    return "unsure";
  }
}
