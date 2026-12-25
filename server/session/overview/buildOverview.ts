// Which sessions are stopped on the user, and how much is running in each project (#4225). Pure: the
// caller hands in what it observed about each session.
import type { AskedQuestion } from "../../../common/askUser.js";
import type { AskQuestionEvent } from "../../../common/askQuestion.js";
import type { Overview, OverviewProject, OverviewWaiting } from "../../../common/overview.js";
import { worktreeLabel } from "../../../common/worktreePath.js";
import { byCodeUnit } from "../../../common/byCodeUnit.js";

/** `key` is equal exactly when two directories hold the same repository. */
export interface ProjectRepo {
  key: string;
  name: string;
}

export interface ObservedSession {
  session: string;
  cwd: string;
  /** The repository its directory's remote names, or null. */
  repo: ProjectRepo | null;
  title: string;
  working: boolean;
  blocked: boolean;
  question: AskQuestionEvent | null;
  answerable: boolean;
  /** When its dialog opened, to put the longest wait first. */
  waitingSinceMs: number | null;
  asked: AskedQuestion | null;
}

const lastSegment = (dir: string): string => dir.split(/[/\\]/).filter(Boolean).at(-1) ?? dir;

/** Clones and worktrees of one repository are one project; a directory with no remote is its own. */
export function projectOf(cwd: string, repo: ProjectRepo | null): ProjectRepo {
  if (repo !== null) return repo;
  return { key: cwd, name: worktreeLabel(cwd)?.repo ?? lastSegment(cwd) };
}

const stateOf = (seen: ObservedSession): "waiting" | "working" | "idle" => {
  if (seen.blocked || seen.asked !== null) return "waiting";
  return seen.working ? "working" : "idle";
};

type Project = ReturnType<typeof projectOf>;

/** Every session's project, one name per project. Two directories sharing a name are told apart by their
 *  whole path. */
function projectsOf(sessions: readonly ObservedSession[]): (seen: ObservedSession) => Project {
  const nameByKey = new Map<string, string>();
  const keysByName = new Map<string, Set<string>>();
  sessions.forEach((seen) => {
    const { key, name } = projectOf(seen.cwd, seen.repo);
    if (nameByKey.has(key)) return;
    nameByKey.set(key, name);
    keysByName.set(name, (keysByName.get(name) ?? new Set()).add(key));
  });
  return (seen) => {
    const own = projectOf(seen.cwd, seen.repo);
    const name = nameByKey.get(own.key) ?? own.name;
    return { key: own.key, name: seen.repo === null && (keysByName.get(name)?.size ?? 0) > 1 ? own.key : name };
  };
}

function projectRows(sessions: readonly ObservedSession[], projectFor: (seen: ObservedSession) => Project): OverviewProject[] {
  const rows = new Map<string, OverviewProject>();
  sessions.forEach((seen) => {
    const { key, name } = projectFor(seen);
    const row = rows.get(key) ?? { key, name, working: 0, waiting: 0, idle: 0 };
    const state = stateOf(seen);
    rows.set(key, { ...row, [state]: row[state] + 1 });
  });
  return [...rows.values()].sort((a, b) => byCodeUnit(a.name, b.name));
}

interface Wait {
  sinceMs: number | null;
  row: OverviewWaiting;
}

/** What a session waits on: its dialog, the question it put with askUser, or both. */
function waitsOf(seen: ObservedSession, project: string): Wait[] {
  const { session, title, question, answerable, asked } = seen;
  const dialog: Wait = { sinceMs: seen.waitingSinceMs, row: { session, project, title, question, answerable, asked: null } };
  const put: Wait[] = asked ? [{ sinceMs: asked.askedAtMs, row: { session, project, title, question: null, answerable: true, asked } }] : [];
  return seen.blocked ? [dialog, ...put] : put;
}

const longestWaitFirst = (a: Wait, b: Wait): number =>
  (a.sinceMs ?? Number.MAX_SAFE_INTEGER) - (b.sinceMs ?? Number.MAX_SAFE_INTEGER) || byCodeUnit(a.row.session, b.row.session);

export function buildOverview(sessions: readonly ObservedSession[]): Omit<Overview, "issues"> {
  const projectFor = projectsOf(sessions);
  const waits = sessions.flatMap((seen) => waitsOf(seen, projectFor(seen).name)).sort(longestWaitFirst);
  return { waiting: waits.map(({ row }) => row), projects: projectRows(sessions, projectFor) };
}
