// Opens the session at work on an issue, or the conversation of one that has stopped, from the Overview (#4308).
import type { IssueRun, QueuedIssue } from "../../common/issueQueue";
import { cellForPanelResume } from "../components/launchCell";
import { gridSessionJump, openSessionInGrid } from "./gridSessionJump";
import { readResumableList, readSessionOccupancy, type ResumableList } from "./useDirLists";
import { openCellAt } from "./useNewTerminal";

export type OpenedImplementer = "opened" | "missing" | "unchecked";

/** A codex conversation is listed under an id of its own, so there only its directory can tell. */
const isListed = (list: ResumableList, agent: QueuedIssue["agent"], session: string): boolean =>
  agent === "codex" ? list.sessions.length > 0 : list.sessions.some(({ id }) => id === session);

/** Attaching to a conversation that is not there would start an empty one in its place, so that is asked first. */
export async function openImplementer(agent: QueuedIssue["agent"], { session, worktree }: IssueRun): Promise<OpenedImplementer> {
  const isInGrid = (): boolean => gridSessionJump.value?.has(session) === true;
  const occupancy = isInGrid() ? null : await readSessionOccupancy(session);
  if (isInGrid() || occupancy?.attached || typeof occupancy?.runningKey === "string") {
    openSessionInGrid(session);
    return "opened";
  }
  const list = occupancy === null ? null : await readResumableList(worktree, agent);
  if (list === null) return "unchecked";
  if (!isListed(list, agent, session)) return "missing";
  if (isInGrid()) openSessionInGrid(session);
  else openCellAt(cellForPanelResume({ id: session, cwd: worktree, agent }), null);
  return "opened";
}
