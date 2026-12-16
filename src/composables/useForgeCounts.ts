// The open issue / pull request counts of the repository a cell's directory belongs to.
//
// One poll per REPOSITORY for the whole page, shared by every cell showing it. Every cell stays
// mounted — the roster parks the rest off-screen — so a timer per cell would cost a request per cell;
// keying by repository rather than directory also means the counts always belong to the repository
// whose links they sit beside.
import { computed, onUnmounted, ref, shallowRef, watch, type Ref } from "vue";
import { FORGE_COUNTS_POLL_MS, isForgeCounts, type ForgeCounts } from "../../common/forgeCounts";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { createLastKnown } from "./lastKnown";

// How often a poll checks whether its answer has aged past FORGE_COUNTS_POLL_MS. The age runs from
// the last completed answer, so the counts shown are at most the poll interval plus this old.
export const FORGE_COUNTS_CHECK_MS = 30_000;

const countsOf = (body: unknown): ForgeCounts | null => (isRecord(body) && isForgeCounts(body.counts) ? body.counts : null);

async function fetchCounts(dir: string): Promise<ForgeCounts | null> {
  const res = await fetchWithTimeout(
    "/api/forge-counts",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  return res.ok ? countsOf(await res.json()) : null;
}

// Outlives a poll, so a repository no cell showed for a while comes back with its counts at once.
const lastCounts = createLastKnown<ForgeCounts | null>();

interface RepoPoll {
  repo: string;
  counts: Ref<ForgeCounts | null>;
  // Any directory of the repository, to ask the server with: every one answers the same.
  dir: string;
  users: number;
  answeredAt_ms: number | null;
  inFlight: boolean;
  timer: ReturnType<typeof setInterval>;
}

const polls = new Map<string, RepoPoll>();

// A failed lookup shows nothing rather than the last answer, and is retried on the poll's schedule.
async function refreshPoll(poll: RepoPoll): Promise<void> {
  if (poll.inFlight) return;
  poll.inFlight = true;
  try {
    poll.counts.value = await fetchCounts(poll.dir);
  } catch {
    poll.counts.value = null;
  } finally {
    lastCounts.set(poll.repo, poll.counts.value);
    poll.inFlight = false;
    poll.answeredAt_ms = Date.now();
  }
}

const isDue = (poll: RepoPoll): boolean => poll.answeredAt_ms === null || Date.now() - poll.answeredAt_ms >= FORGE_COUNTS_POLL_MS;

function refreshIfDue(poll: RepoPoll): void {
  if (document.visibilityState !== "hidden" && isDue(poll)) void refreshPoll(poll);
}

function joinPoll(repo: string, dir: string): RepoPoll {
  const existing = polls.get(repo);
  if (existing) {
    existing.users += 1;
    existing.dir = dir;
    return existing;
  }
  const poll: RepoPoll = {
    repo,
    counts: ref(lastCounts.get(repo) ?? null),
    dir,
    users: 1,
    answeredAt_ms: null,
    inFlight: false,
    timer: setInterval(() => refreshIfDue(poll), FORGE_COUNTS_CHECK_MS),
  };
  polls.set(repo, poll);
  void refreshPoll(poll);
  return poll;
}

function leavePoll(repo: string): void {
  const poll = polls.get(repo);
  if (!poll) return;
  poll.users -= 1;
  if (poll.users > 0) return;
  clearInterval(poll.timer);
  polls.delete(repo);
}

/** Stop and forget every poll — for a spec that mounts the same repository against another reply. */
export function forgetForgeCounts(): void {
  polls.forEach((poll) => clearInterval(poll.timer));
  polls.clear();
}

/** `repo` names the repository the directory's remote resolved to (its web URL), or null for none. */
export function useForgeCounts(cwd: Readonly<Ref<string | null>>, repo: Readonly<Ref<string | null>>) {
  const joined = shallowRef<{ repo: string; poll: RepoPoll } | null>(null);

  function leave(): void {
    if (joined.value) leavePoll(joined.value.repo);
    joined.value = null;
  }

  watch(
    [cwd, repo],
    ([dir, repository]) => {
      leave();
      if (dir && repository) joined.value = { repo: repository, poll: joinPoll(repository, dir) };
    },
    { immediate: true },
  );
  onUnmounted(leave);

  const counts = computed(() => joined.value?.poll.counts.value ?? null);
  // Ask now rather than on the poll's schedule; does nothing while a lookup is already in flight.
  const refresh = async (): Promise<void> => {
    if (joined.value) await refreshPoll(joined.value.poll);
  };
  return { counts, refresh };
}
