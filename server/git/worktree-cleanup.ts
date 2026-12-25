// The facts behind the Processes page's worktree list (#2219): every managed worktree of every repo
// a terminal has run in, with what would be lost or interrupted by removing it. The verdict is
// common/worktreeCleanup.ts; this only reads git, tmux and the session records.
import { existsSync } from "node:fs";
import { baseStartPoint, defaultBaseBranch, git, listWorktrees, repoRoot, type WorktreeInfo } from "./worktrees.js";
import { mapConcurrent } from "../infra/async/mapConcurrent.js";
import { isWithin } from "../infra/fs/path-within.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { tmuxAttachedCountsAsync, tmuxHeldIfInstalled, tmuxPaneCwdsAsync } from "../infra/process/tmux.js";
import { dirSession, survivorSnapshot } from "../session/dir-session.js";
import { commandDirs } from "../session/pty/command-ptys.js";
import { endingAgents } from "../session/pty/ending-ptys.js";
import { devTerminalCwdsHydrated, ptys, sessionCwd } from "../session/registry.js";
import { IGNORED_LISTED_MAX, worktreeStatus, type WorktreeCleanupRow } from "../../common/worktreeCleanup.js";

// Each repo is a handful of git calls; a few at once keeps a long cwd history from forking dozens.
const GIT_CONCURRENCY = 4;

/** The main checkout of each folder that still exists, once per repo. */
async function reposOf(cwds: readonly string[]): Promise<string[]> {
  const existing = [...new Set(cwds)].filter((cwd) => existsSync(cwd));
  const roots = await mapConcurrent(existing, GIT_CONCURRENCY, (cwd) => repoRoot(cwd));
  return [...new Set(roots.flatMap((root) => root ?? []))].sort((a, b) => a.localeCompare(b));
}

async function statusOf(worktreePath: string): Promise<{ dirty: boolean; ignored: string[] }> {
  const res = await git(["status", "--porcelain", "--ignored"], worktreePath);
  return worktreeStatus(res.ok ? res.stdout : null);
}

const isMerged = async (repo: string, head: string, startPoint: string): Promise<boolean> =>
  head !== "" && (await git(["merge-base", "--is-ancestor", head, startPoint], repo)).ok;

interface UsageFacts {
  /** Null when nobody can say where panes are: then every worktree counts as in use. */
  paneCwds: readonly string[] | null;
  inAgentSession: (dir: string) => Promise<boolean>;
}

async function rowOf(repo: string, base: string, startPoint: string, worktree: WorktreeInfo, usage: UsageFacts): Promise<WorktreeCleanupRow> {
  const exists = existsSync(worktree.path);
  const status = exists ? await statusOf(worktree.path) : { dirty: false, ignored: [] };
  return {
    repo,
    base,
    path: worktree.path,
    branch: worktree.branch,
    head: worktree.head,
    exists,
    dirty: status.dirty,
    ignored: status.ignored.slice(0, IGNORED_LISTED_MAX),
    ignoredCount: status.ignored.length,
    merged: await isMerged(repo, worktree.head, startPoint),
    inUse: holdsPane(usage.paneCwds, worktree.path) || (exists && (await usage.inAgentSession(worktree.path))),
  };
}

async function repoRows(repo: string, usage: UsageFacts): Promise<WorktreeCleanupRow[]> {
  const base = await defaultBaseBranch(repo);
  const startPoint = await baseStartPoint(repo, base);
  const worktrees = await listWorktrees(repo);
  return mapConcurrent(worktrees, GIT_CONCURRENCY, (worktree) => rowOf(repo, base, startPoint, worktree, usage));
}

/** Where tmux's panes stand. Null when that cannot be told of one: it could be standing anywhere, and nothing can be shown to be
 *  unused. */
async function tmuxDirsOrUnknown(): Promise<readonly string[] | null> {
  const listed = await tmuxPaneCwdsAsync();
  // Not by whether tmux was found at the start: a look that failed then says nothing of what runs in it.
  if (listed === null) return (await tmuxHeldIfInstalled())?.length === 0 ? [] : null;
  await devTerminalCwdsHydrated;
  const dirs = listed.map(({ session, cwd }) => cwd ?? sessionCwd(session));
  return dirs.every((dir) => dir !== null) ? dirs : null;
}

/** Everywhere a program of ours may stand, or null when that cannot be told. A terminal that is not tmux's is in no list of
 *  tmux's, whether or not tmux answers; and one that was told to end works on until it has. */
async function paneCwdsOrUnknown(): Promise<readonly string[] | null> {
  const inTmux = await tmuxDirsOrUnknown();
  if (inTmux === null) return null;
  const direct = [...ptys.values()].filter(({ tmux }) => !tmux).map(({ cwd }) => cwd);
  return [...inTmux, ...direct, ...endingAgents().map(([, { cwd }]) => cwd), ...commandDirs()];
}

async function agentSessionLook(): Promise<UsageFacts["inAgentSession"]> {
  const [tmuxCounts, running] = await Promise.all([tmuxAttachedCountsAsync(), survivorSnapshot()]);
  const now = Date.now();
  // dirSession also answers with a finished conversation that could be resumed; only a RUNNING
  // one holds the worktree.
  return async (dir) => {
    const session = await dirSession(dir, tmuxCounts, now, running);
    return session !== null && (session.attached || running.has(session.id));
  };
}

const usageFacts = async (): Promise<UsageFacts> => ({ inAgentSession: await agentSessionLook(), paneCwds: await paneCwdsOrUnknown() });

const holdsPane = (paneCwds: readonly string[] | null, worktree: string): boolean =>
  paneCwds === null || paneCwds.some((cwd) => isWithin(canonicalPath(worktree), canonicalPath(cwd)));

/** Whether anybody works in it, a shell too. True when that cannot be told. */
export async function isWorktreeInUse(worktree: string): Promise<boolean> {
  const inAgentSession = await agentSessionLook();
  // Last, for that takes its time and whoever comes meanwhile counts.
  return (await inAgentSession(worktree)) || holdsPane(await paneCwdsOrUnknown(), worktree);
}

/** Every managed worktree of the repos behind `cwds`. */
export async function worktreeCleanupRows(cwds: readonly string[]): Promise<WorktreeCleanupRow[]> {
  const repos = await reposOf(cwds);
  const usage = await usageFacts();
  const perRepo = await mapConcurrent(repos, GIT_CONCURRENCY, (repo) => repoRows(repo, usage));
  return perRepo.flat();
}

/** One managed worktree read again, for the moment it is about to be removed: the list the page
 *  showed may be minutes old, and a commit or a terminal since then must stop the removal. Null
 *  when `worktreePath` is not a managed worktree of `repoDir`. */
export async function cleanupRowAt(repoDir: string, worktreePath: string): Promise<WorktreeCleanupRow | null> {
  const repo = await repoRoot(repoDir);
  if (repo === null) return null;
  const target = canonicalPath(worktreePath);
  const worktree = (await listWorktrees(repo)).find((candidate) => canonicalPath(candidate.path) === target);
  if (worktree === undefined) return null;
  const base = await defaultBaseBranch(repo);
  return rowOf(repo, base, await baseStartPoint(repo, base), worktree, await usageFacts());
}

/** Delete `branch` only while it still points at `head`, the commit that was found merged. A commit
 *  made after that check moves the ref, `update-ref` then refuses, and the branch stays — so the
 *  check and the deletion cannot be split by a commit the way a `branch -D` after them could. */
export async function deleteBranchIfAt(repo: string, branch: string, head: string): Promise<boolean> {
  return (await git(["update-ref", "-d", `refs/heads/${branch}`, head], repo)).ok;
}
