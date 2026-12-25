// What startIssueSession accepts, what it counts against the limit, and what it tells the caller
// (#3413). Pure: the route hands in the table, which sessions are still running, and the limit.
import { isRecord } from "../../common/isRecord.js";
import { issueKey } from "../../common/issueQueue.js";
import { isIssueNumber } from "../../common/prPhase.js";
import { githubRepoName, isRepoEntry } from "../../common/repoEntry.js";
import { agentCarriesFullGuiMcp, FULL_GUI_MCP_AGENTS, type FullGuiMcpAgent } from "../../common/guiMcpAgents.js";
import { isTerminalAgent } from "../../common/sessionAgent.js";
import { forgeFromRepoEntry } from "../git/forge-host.js";
import type { Parsed } from "./sessionAsk.js";

/** How an implementer's work ended, as the watch saw it (routes/issueSessionWatch.ts). */
export type IssueSessionEnd = "merged" | "closed" | "ended";

/** An implementer startIssueSession or the issue queue started. */
export interface IssueSession {
  session: string;
  /** The session that started it, and the one told about it; null when the issue queue did, which tells nobody. */
  parent: string | null;
  repo: string;
  issue: number;
  agent: FullGuiMcpAgent;
  worktree: string;
  branch: string;
  /** When it was started: a PR from its branch that was over before this is an earlier attempt's. */
  startedAtMs: number;
  /** Set once, by the watch or a close; a finished implementer no longer holds a place. */
  finished: IssueSessionEnd | null;
  /** The caller was told it is waiting on the user, and is not told again until that changes. */
  blockedTold: boolean;
  /** Passes in a row on which gh could not say how its PR stands (routes/issueSessionWatch.ts). */
  prUnreadable: number;
}

export interface StartRequest {
  repo: string;
  issue: number;
  agent: FullGuiMcpAgent;
}

const AGENTS_TEXT = FULL_GUI_MCP_AGENTS.join(", ");

/** The agents a started session can be handed the review tools on: the ones given their MCP per spawn. */
function agentOf(value: unknown): FullGuiMcpAgent | null {
  if (value === undefined) return "claude";
  return typeof value === "string" && isTerminalAgent(value) && agentCarriesFullGuiMcp(value) ? value : null;
}

export function parseStartRequest(body: unknown): Parsed<StartRequest> {
  const record = isRecord(body) ? body : {};
  const { repo, issue } = record;
  if (typeof repo !== "string" || !isRepoEntry(repo)) return { ok: false, error: "`repo` must be the repository, as owner/repo." };
  const onGitHub = githubRepoName(repo);
  // Saved under its name, which one that is none of GitHub's could not be read back by.
  if (onGitHub === null && forgeFromRepoEntry(repo)?.kind === "github") return { ok: false, error: "`repo` must be the repository, as owner/repo." };
  if (!isIssueNumber(issue)) return { ok: false, error: "`issue` must be the issue number." };
  const agent = agentOf(record.agent);
  if (agent === null) return { ok: false, error: `\`agent\` must be one of ${AGENTS_TEXT}, or left out for claude.` };
  // One name for one repository, however it was written: it is compared, saved and put into GitHub's addresses.
  return { ok: true, repo: onGitHub ?? repo.trim(), issue, agent };
}

/** Still working on its issue: running here, and not yet merged, closed or ended. */
const working = (entry: IssueSession, isRunning: (session: string) => boolean): boolean => entry.finished === null && isRunning(entry.session);

/** The places taken: by every implementer whose end is not written down yet, since one that ended can be opened again until then,
 *  and by the issues in `taken`, which are being started or closed. One that has just spawned is both for a moment. */
export function runningCount(sessions: Iterable<IssueSession>, taken: ReadonlySet<string>): number {
  return [...sessions].filter((entry) => entry.finished === null && !taken.has(issueKey(entry))).length + taken.size;
}

export function limitRefusal(running: number, limit: number): string | null {
  if (running < limit) return null;
  return `${running} implementers are already running, the most maxIssueSessions allows (${limit}). Start the next issue when one of them finishes.`;
}

/** The implementer already working on this issue, when one is still running. */
export function runningFor(
  sessions: Iterable<IssueSession>,
  request: { repo: string; issue: number },
  isRunning: (session: string) => boolean,
): IssueSession | undefined {
  return [...sessions].find((entry) => issueKey(entry) === issueKey(request) && working(entry, isRunning));
}

export function startedMessage(entry: IssueSession, running: number, limit: number): string {
  return `Started ${entry.agent} session ${entry.session} on ${entry.repo}#${entry.issue} in ${entry.worktree}. It runs the issue to merge and asks the user its own questions in its cell. ${running} of ${limit} implementers are running.`;
}

interface Notice {
  isVoid: boolean;
}

/** By the table and session: what is still to be said of its implementer. Kept only until it is said. */
const unsaid = new WeakMap<ReadonlyMap<string, IssueSession>, Map<string, Set<Notice>>>();

/** Something to be said of an implementer, which is no longer so once work goes on in the same session. */
export function noticeOf(sessions: ReadonlyMap<string, IssueSession>, entry: IssueSession): { isVoid: () => boolean; said: () => void } {
  const now = sessions.get(entry.session);
  const notice: Notice = { isVoid: now !== undefined && now !== entry && now.finished === null };
  const bySession = unsaid.get(sessions) ?? new Map<string, Set<Notice>>();
  const ofSession = bySession.get(entry.session) ?? new Set<Notice>();
  unsaid.set(sessions, bySession.set(entry.session, ofSession.add(notice)));
  const said = (): void => {
    ofSession.delete(notice);
    if (ofSession.size === 0 && bySession.get(entry.session) === ofSession) bySession.delete(entry.session);
  };
  return { isVoid: () => notice.isVoid, said };
}

/** Follows an implementer in the place of any that had its session before. */
export function followInstead(sessions: Map<string, IssueSession>, entry: IssueSession): void {
  const ofSession = unsaid.get(sessions)?.get(entry.session) ?? new Set<Notice>();
  ofSession.forEach((notice) => Object.assign(notice, { isVoid: true }));
  sessions.set(entry.session, entry);
}
