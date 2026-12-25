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

const GO_ON =
  "This worktree was there before you: an earlier session may have worked on the issue in it. Before anything else, see what is there (uncommitted changes, commits, what was pushed) and whether this branch has a pull request, open or closed, with its reviews and checks. Go on with that work rather than start over.";

const goOnFrom = (branch: string): string =>
  `An earlier session worked on the issue on the branch ${branch}, in a worktree that is gone. Before anything else, fetch, and see whether that branch was pushed and whether it has a pull request, open or closed, with its reviews and checks. When it was pushed, bring its commits into your branch and go on with that work rather than start over.`;

export interface WorkBefore {
  /** The worktree was there already. */
  isReused?: boolean;
  /** The branch of the last implementer, when its worktree is gone. */
  leftOn?: string | null;
}

/** The implementer's first turn. Prose rather than a `/skill` line, which codex and copilot do not read. */
export function implementerSeed(request: { repo: string; issue: number }, parent: string | null, { isReused = false, leftOn = null }: WorkBefore = {}): string {
  const starter = parent === null ? "The issue queue started you and follows your PR." : `Session ${parent} started you and is told when you finish or stop.`;
  return [
    `Use the "mulmoterminal-issue-to-merge" skill to take ${request.repo}#${request.issue} (https://github.com/${request.repo}/issues/${request.issue}) to merge, working in this directory, which is the issue's worktree. Work on the branch it is on and open the PR from that branch: it is how your PR is followed.`,
    ...(isReused ? [GO_ON] : []),
    ...(leftOn === null ? [] : [goOnFrom(leftOn)]),
    `${starter} Ask your questions here, in this session: the user answers them in this cell.`,
  ].join("\n\n");
}

export function startedMessage(entry: IssueSession, running: number, limit: number): string {
  return `Started ${entry.agent} session ${entry.session} on ${entry.repo}#${entry.issue} in ${entry.worktree}. It runs the issue to merge and asks the user its own questions in its cell. ${running} of ${limit} implementers are running.`;
}
