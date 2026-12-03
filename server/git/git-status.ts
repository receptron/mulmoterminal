// Read-only git status for a terminal's working dir, so the header can always show
// branch / dirty / ahead·behind without the user running `git status`. Reuses the
// shared git runner and never throws — a non-repo dir is just `repo:false`.
import type { GitStatus } from "../../common/gitStatus.js";
import { git, gitTopLevel } from "./worktrees.js";
import { dirtyCount } from "./dirty-count.js";
import { parseStatusV2 } from "./status-v2.js";
import { mayReuse, type PastRead } from "./status-backoff.js";
import { coalesceByKey, type CoalesceOptions } from "../infra/async/coalesce-by-key.js";
import { concurrencyLimit } from "../infra/async/concurrency-limit.js";

const NOT_REPO: GitStatus = { repo: false, branch: null, detached: false, dirty: 0, ahead: 0, behind: 0, upstream: false };

const toCount = (s: string): number => {
  const n = parseInt(s.trim(), 10);
  return Number.isFinite(n) ? n : 0;
};

// The current branch, or detached when HEAD isn't on a branch. Exported for the callers
// that want only the branch — one git call instead of gitStatus's four. `symbolic-ref`
// resolves the branch even on an UNBORN branch (fresh `git init` before the first
// commit), where `rev-parse --abbrev-ref HEAD` fails; it also fails cleanly on a
// detached HEAD, which we then confirm by whether HEAD resolves to a commit.
export async function currentBranch(cwd: string): Promise<{ branch: string | null; detached: boolean }> {
  const sym = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd);
  const name = sym.ok ? sym.stdout.trim() : "";
  if (name) return { branch: name, detached: false };
  const head = await git(["rev-parse", "--verify", "--quiet", "HEAD"], cwd);
  return { branch: null, detached: head.ok };
}

// ahead/behind vs the tracking branch. `--left-right @{upstream}...HEAD` prints
// "<behind>\t<ahead>"; a missing upstream makes the command fail → upstream:false.
async function aheadBehind(cwd: string): Promise<{ ahead: number; behind: number; upstream: boolean }> {
  const res = await git(["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], cwd);
  if (!res.ok) return { ahead: 0, behind: 0, upstream: false };
  const [behind, ahead] = res.stdout.trim().split(/\s+/);
  return { ahead: toCount(ahead ?? ""), behind: toCount(behind ?? ""), upstream: true };
}

/** The status read the long way: a process each for the branch, the dirty count and ahead/behind.
 *  Kept as the fallback, and as what the one-process read is tested against. */
export async function readGitStatusParts(cwd: string): Promise<GitStatus> {
  const [head, dirty, ab] = await Promise.all([currentBranch(cwd), dirtyCount(cwd), aheadBehind(cwd)]);
  return { repo: true, branch: head.branch, detached: head.detached, dirty, ahead: ab.ahead, behind: ab.behind, upstream: ab.upstream };
}

// One process instead of four or five: where starting a process is slow (Windows under load,
// #3801), the poll's cost is the number of processes, not their work. If that one read fails (a
// timeout), the long way still answers what it can, as it did before.
async function readGitStatus(cwd: string): Promise<GitStatus> {
  const res = await git(["status", "--porcelain=v2", "--branch"], cwd);
  const parsed = res.ok ? parseStatusV2(res.stdout) : null;
  return parsed ? { repo: true, ...parsed } : readGitStatusParts(cwd);
}

// One read per WORKTREE at a time, not per cwd string. Every cell open on the same checkout asks
// this question on its own poll, and each read costs a git process that scans the whole
// worktree — on a busy machine those overlap, and overlapping is what makes each one slower
// (#2164). Keyed by the top level because the answer does not vary within a worktree: `git status
// --porcelain`, the branch and ahead/behind are identical from the root and from any subdirectory,
// and a cell's cwd can be a subdirectory of another cell's (the launch panel takes any directory
// and then records it as a preset), which a per-cwd key would let stack again (Codex review).
//
// Resolving that key is itself a git process, and it is coalesced too — by cwd, because the cwd is
// all we have before `rev-parse` answers. Without it the key lookup is a gap in which a caller is
// not yet registered: two reads of one cwd could both be mid-`rev-parse`, and the later one would
// find the earlier one already finished and start a second full read (#2196).
//
// Keyed by cwd and NOT by the top level, which would be circular — and the read below stays keyed
// by the top level, since per-cwd keying there is what #2164 rejected: one cell's cwd can be a
// subdirectory of another's, and per-cwd those two would stack reads of one worktree again.
//
// `fresh` is forwarded here too. It is the forced post-turn read, and a turn is arbitrary work: one
// that runs `git init` or `git worktree add` CHANGES the root, so a forced read joining a lookup
// that started before it would answer about the directory as it was.
// Each shared run carries how long IT took, so a caller that joined it late learns the run's
// duration rather than only its own wait — a 2 s read joined at 1.9 s is still a 2 s read (Codex
// round 2 on #3812).
interface Timed<T> {
  value: T;
  ms: number;
}
async function timed<T>(run: () => Promise<T>): Promise<Timed<T>> {
  const startedAt = Date.now();
  const value = await run();
  return { value, ms: Date.now() - startedAt };
}
const coalesce = coalesceByKey<string, Timed<GitStatus>>();
const coalesceTopLevel = coalesceByKey<string, Timed<string | null>>();

// The coalescers share a read per worktree, but a grid of cells on DIFFERENT worktrees still starts
// one git each, all at once, and where starting a process is slow (Windows under load, #3801) they
// slow each other down. So at most this many run together, across every worktree; the rest wait.
// The wait is inside `timed`, so on a machine that is behind, the reads take long enough for the
// slow-read reuse (status-backoff.ts) to space them out.
export const MAX_CONCURRENT_STATUS_GIT = 3;
const gitSlots = concurrencyLimit(MAX_CONCURRENT_STATUS_GIT);

// The last answer per cwd and how long it took, so a slow one can be served again for a while
// (status-backoff.ts). Kept per cwd, before the top-level lookup, because that lookup is a git
// process too. Bounded: the oldest is dropped once there are more cwds than any grid shows.
const MAX_REMEMBERED_CWDS = 256;
const lastReads = new Map<string, PastRead & { status: GitStatus; started: number }>();
// The order reads STARTED in. A forced read skips the coalescer, so a poll that started before a
// turn ended can finish after the forced read that followed it; remembering the poll then would
// serve the world before the turn for the whole window. A read only replaces an earlier one.
const order = { started: 0 };

function remember(cwd: string, status: GitStatus, readMs: number, started: number): void {
  const held = lastReads.get(cwd);
  if (held && held.started > started) return;
  lastReads.delete(cwd);
  lastReads.set(cwd, { status, readMs, endedAt: Date.now(), started });
  const oldest = lastReads.keys().next().value;
  if (lastReads.size > MAX_REMEMBERED_CWDS && oldest !== undefined) lastReads.delete(oldest);
}

/** The answer, and how long the git work behind it took. */
async function readNow(cwd: string, opts?: CoalesceOptions): Promise<Timed<GitStatus>> {
  const top = await coalesceTopLevel(cwd, () => timed(() => gitSlots(() => gitTopLevel(cwd))), opts);
  if (!top.value) return { value: NOT_REPO, ms: top.ms };
  const read = await coalesce(top.value, () => timed(() => gitSlots(() => readGitStatus(cwd))), opts);
  return { value: read.value, ms: top.ms + read.ms };
}

export async function gitStatus(cwd: string, opts?: CoalesceOptions): Promise<GitStatus> {
  const past = lastReads.get(cwd);
  if (past && mayReuse(past, Date.now(), opts?.fresh === true)) return past.status;
  const started = ++order.started;
  const read = await readNow(cwd, opts);
  remember(cwd, read.value, read.ms, started);
  return read.value;
}
