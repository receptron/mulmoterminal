// Which sessions are stopped on the user, and how much is running in each project (#4225). Pure: the
// caller hands in what it observed about each session.
import type { AskQuestionEvent } from "../../../common/askQuestion.js";
import type { Overview, OverviewProject, OverviewWaiting } from "../../../common/overview.js";
import { worktreeLabel } from "../../../common/worktreePath.js";
import { byCodeUnit } from "../../../common/byCodeUnit.js";
import { waitingOnPermission } from "../../routes/issueSessionWatch.js";

export interface DialogSignals {
  openQuestions: number;
  /** Undefined until this process hears a hook from the session, as after a restart. */
  newestHookEvent: string | undefined;
  /** What the persisted activity says: stopped on a dialog. */
  recordedAsBlocked: boolean;
}

/** The hooks decide once any has been heard: the recorded activity can keep saying "blocked" after the
 *  dialog was answered, until the turn moves on. */
export function stoppedOnDialog({ openQuestions, newestHookEvent, recordedAsBlocked }: DialogSignals): boolean {
  if (openQuestions > 0) return true;
  if (newestHookEvent === undefined) return recordedAsBlocked;
  return waitingOnPermission(newestHookEvent);
}

export interface ObservedSession {
  session: string;
  cwd: string;
  /** The repository its directory's remote names, or null. */
  repo: string | null;
  title: string;
  working: boolean;
  blocked: boolean;
  question: AskQuestionEvent | null;
  answerable: boolean;
  /** When its state last moved, to put the longest wait first. */
  changedAtMs: number | null;
}

const lastSegment = (dir: string): string => dir.split(/[/\\]/).filter(Boolean).at(-1) ?? dir;

/** Clones and worktrees of one repository are one project; a directory with no remote is its own. */
export function projectOf(cwd: string, repo: string | null): { key: string; name: string } {
  if (repo !== null) return { key: repo.toLowerCase(), name: repo };
  return { key: cwd, name: worktreeLabel(cwd)?.repo ?? lastSegment(cwd) };
}

const stateOf = (seen: ObservedSession): "waiting" | "working" | "idle" => {
  if (seen.blocked) return "waiting";
  return seen.working ? "working" : "idle";
};

function projectRows(sessions: readonly ObservedSession[]): OverviewProject[] {
  const rows = new Map<string, OverviewProject>();
  sessions.forEach((seen) => {
    const { key, name } = projectOf(seen.cwd, seen.repo);
    const row = rows.get(key) ?? { key, name, working: 0, waiting: 0, idle: 0 };
    const state = stateOf(seen);
    rows.set(key, { ...row, [state]: row[state] + 1 });
  });
  return [...rows.values()].sort((a, b) => byCodeUnit(a.name, b.name));
}

const waitingRow = (seen: ObservedSession): OverviewWaiting => ({
  session: seen.session,
  project: projectOf(seen.cwd, seen.repo).name,
  title: seen.title,
  question: seen.question,
  answerable: seen.answerable,
});

const longestWaitFirst = (a: ObservedSession, b: ObservedSession): number =>
  (a.changedAtMs ?? Number.MAX_SAFE_INTEGER) - (b.changedAtMs ?? Number.MAX_SAFE_INTEGER) || byCodeUnit(a.session, b.session);

export function buildOverview(sessions: readonly ObservedSession[]): Overview {
  const waiting = sessions.filter((seen) => seen.blocked).sort(longestWaitFirst);
  return { waiting: waiting.map(waitingRow), projects: projectRows(sessions) };
}
