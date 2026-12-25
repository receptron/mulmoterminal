// What became of the user's word on an issue (#4308). Kept apart from its card, which goes and comes back with the list and with the page.
import { reactive } from "vue";
import { issueKey, revisionOf, type IssueDecision, type QueuedIssue } from "../../common/issueQueue";
import { decideIssue, type DecisionResult } from "./issueQueueApi";
import { issuesForUser, listReadAgain } from "./overviewStore";

interface Decision {
  phase: "asking" | "sending" | "sent" | "reading";
  notSaved: Exclude<DecisionResult, "saved"> | null;
}

const UNDECIDED: Decision = { phase: "asking", notSaved: null };
const decisions = reactive(new Map<string, Decision>());

/** The issue as it is shown: once anything about it changes, it is asked about anew. */
export const askedAs = (item: QueuedIssue): string => `${issueKey(item)} ${revisionOf(item)}`;

export const decisionOn = (item: QueuedIssue): Decision => decisions.get(askedAs(item)) ?? UNDECIDED;

export async function decide(act: IssueDecision, item: QueuedIssue): Promise<void> {
  if (decisionOn(item).phase !== "asking") return;
  const asked = askedAs(item);
  decisions.set(asked, { phase: "sending", notSaved: null });
  const result = await decideIssue(act, item);
  const notSaved = result === "saved" ? null : result;
  decisions.set(asked, { phase: notSaved === null ? "sent" : "reading", notSaved });
  // What is shown until then may be older than the decision. Still there after it: it is held anew, or as it was before.
  await listReadAgain();
  if (notSaved !== null && issuesForUser.value.some((one) => askedAs(one) === asked)) decisions.set(asked, { phase: "asking", notSaved });
  else decisions.delete(asked);
}
