// Opens the session at work on an issue, or the conversation of one that has stopped, from the Overview (#4308).
import { isImplementerConversation, type ImplementerConversation, type IssueRun, type QueuedIssue } from "../../common/issueQueue";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { gridSessionJump, openSessionInGrid } from "./gridSessionJump";
import { onScreenNow, stillOnScreen } from "./onScreen";
import { placeStartedChat } from "./placeStartedChat";

/** Why it was not opened. */
export type NotOpenedImplementer = "elsewhere" | "missing" | "gone" | "unchecked";

async function readConversation(session: string): Promise<ImplementerConversation | null> {
  try {
    const res = await fetchWithTimeout(`/api/issue-queue/conversation?session=${encodeURIComponent(session)}`);
    const body: unknown = res.ok ? await jsonBody(res) : null;
    return isImplementerConversation(body) ? body : null;
  } catch {
    return null;
  }
}

const isConnectedHere = (session: string): boolean => gridSessionJump.value?.holds(session) === true;

/** Null once it is opened. The user may have gone elsewhere while the server was asked: then their screen stays. */
export async function openImplementer(agent: QueuedIssue["agent"], { session, worktree }: IssueRun): Promise<NotOpenedImplementer | null> {
  const screen = onScreenNow();
  const found: ImplementerConversation | null = isConnectedHere(session) ? { state: "open", id: session, isAttached: true } : await readConversation(session);
  if (found?.state !== "open") return found?.state ?? "unchecked";
  if (isConnectedHere(found.id)) {
    if (stillOnScreen(screen)) openSessionInGrid(found.id);
    return null;
  }
  if (found.isAttached) return "elsewhere";
  placeStartedChat({ id: found.id, agent, draft: false, resumedIn: worktree }, screen);
  return null;
}
