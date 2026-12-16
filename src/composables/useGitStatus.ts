// Polls GET /api/git-status for a terminal's dir so the header can always show
// branch / dirty / ahead·behind. Refreshes on mount, on cwd change, and on the
// shared visible-only poll (window focus, tab visibility, a light interval) —
// see usePollWhileVisible. `refresh` is exposed so a caller can force an update
// right after a turn finishes.
import { ref, watch, type Ref } from "vue";
import { usePollWhileVisible } from "./usePollWhileVisible";
import type { GitStatus } from "../../common/gitStatus";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { dirApiUrl } from "./dirAddress";
import { createLastKnown } from "./lastKnown";

const POLL_MS = 10_000;
const isGitStatus = (v: unknown): v is GitStatus => isRecord(v) && typeof v.repo === "boolean";

// Per directory key, so a cell switching back to a directory shows its branch before the read answers.
const lastStatus = createLastKnown<GitStatus>();
const lastStatusOf = (dir: string | null): GitStatus | null => (dir ? (lastStatus.get(dir) ?? null) : null);

const NEVER_HIDDEN: Readonly<Ref<boolean>> = ref(false);

/** `cwd` is a directory key (dirAddress.ts): a remote one is read through the gateway. `hidden` is
 *  true while nothing shows the status (a thumbnail's header has no git chip): no read is sent
 *  then, since each one costs the server a git process (#3801), and one is sent on coming back. */
export function useGitStatus(cwd: Ref<string | null>, hidden: Readonly<Ref<boolean>> = NEVER_HIDDEN) {
  const status = ref<GitStatus | null>(lastStatusOf(cwd.value));
  let req = 0;
  let active = 0;
  // A forced read asked for while hidden: the read on coming back must not join an older one.
  let forcedWhileHidden = false;

  // `forced` is the exposed refresh — a caller that just saw a turn finish and needs to see
  // what it wrote. The server coalesces same-dir reads, and a read already in flight may have
  // sampled the tree BEFORE the turn wrote, so a forced read asks not to join one (#2164 review).
  async function read(forced: boolean): Promise<void> {
    // Bump the token BEFORE the early return: switching a cell to a dir-less state (e.g. a
    // launcher cell) must invalidate an in-flight fetch for the previous dir, or its late
    // response would apply `my === req` and put the old branch chip back. (#620.)
    const my = ++req;
    const dir = cwd.value;
    if (!dir) {
      status.value = null;
      return;
    }
    active += 1;
    const remember = lastStatus.setterFor(dir);
    try {
      const url = dirApiUrl(dir, "/api/git-status", forced ? { fresh: "1" } : {});
      const res = await fetchWithTimeout(url, undefined, SLOW_COMMAND_TIMEOUT_MS);
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (my !== req) return;
      status.value = isGitStatus(data) ? data : null;
      // Only this view's newest read is remembered, and an unreadable body is not an answer.
      if (isGitStatus(data)) remember(data);
    } catch {
      // leave the last value; the next tick retries
    } finally {
      active -= 1;
    }
  }

  // Only the TICK may be skipped. The server answer costs four git processes over the whole
  // worktree, so on a busy machine a read outlives the interval — and a tick that fires anyway
  // stacks reads that then slow each other down further (#2164). A cwd change asks about a
  // different directory, and the exposed `refresh` is a deliberate request after a turn; both
  // must go through regardless of what is in flight.
  usePollWhileVisible(() => {
    if (active === 0 && !hidden.value) void read(false);
  }, POLL_MS);
  // The new directory's last known status at once, never the previous directory's.
  watch(cwd, (dir) => {
    status.value = lastStatusOf(dir);
    void read(false);
  });
  watch(hidden, (isHidden) => {
    if (isHidden) return;
    const forced = forcedWhileHidden;
    forcedWhileHidden = false;
    void read(forced);
  });

  async function refresh(): Promise<void> {
    if (!hidden.value) return read(true);
    forcedWhileHidden = true;
  }

  return { status, refresh };
}
