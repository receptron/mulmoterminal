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

// How often a poll checks whether its answer has aged past FORGE_COUNTS_POLL_MS, from the last
// completed answer. Counts remembered from an earlier visit are shown until the poll's first answer.
export const FORGE_COUNTS_CHECK_MS = 30_000;

interface CountsAnswer {
  counts: ForgeCounts | null;
  // The web URL of the repository the server counted, resolved by itself from the directory.
  repo: string | null;
}

const countsAnswerOf = (body: unknown): CountsAnswer | null =>
  isRecord(body) && "counts" in body
    ? { counts: isForgeCounts(body.counts) ? body.counts : null, repo: typeof body.repo === "string" ? body.repo : null }
    : null;

// Throws on a failed or unreadable answer, so it is never remembered as one.
async function fetchCounts(dir: string): Promise<CountsAnswer> {
  const res = await fetchWithTimeout(
    "/api/forge-counts",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  const answer = countsAnswerOf(res.ok ? await res.json() : null);
  if (!answer) throw new Error(`/api/forge-counts gave no answer for ${dir} (HTTP ${res.status})`);
  return answer;
}

// Outlives a poll, so a repository no cell showed for a while comes back with its counts at once.
const lastCounts = createLastKnown<ForgeCounts>();

interface RepoPoll {
  // The repository's web URL — what the counts must have been counted for to be shown.
  repo: string;
  counts: Ref<ForgeCounts | null>;
  // The directory of each cell showing it, one entry per cell. The newest asks the server: any member
  // answers for the repository, and one that left may since have moved to another remote.
  members: string[];
  answeredAt_ms: number | null;
  inFlight: boolean;
  // A refresh asked for while a lookup was out, which may have sampled before what the caller saw.
  again: boolean;
  timer: ReturnType<typeof setInterval>;
}

const polls = new Map<string, RepoPoll>();

const isLive = (poll: RepoPoll): boolean => polls.get(poll.repo) === poll;

// Every cell on that directory goes to the front together: one entry per cell, all equally unable.
function passOver(poll: RepoPoll, dir: string): void {
  poll.members = [...poll.members.filter((member) => member === dir), ...poll.members.filter((member) => member !== dir)];
}

// Anything but counts for this repository — another repository's, a refusal (the directory is gone),
// an unreadable or failed answer — says the asking directory cannot answer. When another member's
// can, it asks next, at the next check rather than a poll interval later (false: not answered).
function unusable(poll: RepoPoll, dir: string, failed: boolean): boolean {
  if (poll.members.some((member) => member !== dir)) {
    passOver(poll, dir);
    return false;
  }
  if (failed) poll.counts.value = null; // the only directory failed: show nothing, retry on schedule
  return true;
}

async function lookUpCounts(poll: RepoPoll): Promise<boolean> {
  const remember = lastCounts.setterFor(poll.repo);
  const dir = askingDir(poll);
  try {
    const answer = await fetchCounts(dir);
    if (!isLive(poll)) return true;
    if (answer.repo !== poll.repo) return unusable(poll, dir, false);
    poll.counts.value = answer.counts;
    if (answer.counts) remember(answer.counts);
    return true;
  } catch {
    return isLive(poll) ? unusable(poll, dir, true) : true;
  }
}

async function refreshPoll(poll: RepoPoll, queueIfBusy = false): Promise<void> {
  if (poll.inFlight) {
    poll.again ||= queueIfBusy;
    return;
  }
  poll.inFlight = true;
  let answered = true;
  try {
    answered = await lookUpCounts(poll);
  } finally {
    poll.inFlight = false;
    poll.answeredAt_ms = answered ? Date.now() : null;
  }
  const rerun = poll.again && isLive(poll);
  poll.again = false;
  if (rerun) await refreshPoll(poll);
}

const isDue = (poll: RepoPoll): boolean => poll.answeredAt_ms === null || Date.now() - poll.answeredAt_ms >= FORGE_COUNTS_POLL_MS;

function refreshIfDue(poll: RepoPoll): void {
  if (document.visibilityState !== "hidden" && isDue(poll)) void refreshPoll(poll);
}

const askingDir = (poll: RepoPoll): string => poll.members[poll.members.length - 1] ?? "";

function joinPoll(repo: string, dir: string): RepoPoll {
  const existing = polls.get(repo);
  if (existing) {
    existing.members.push(dir);
    return existing;
  }
  const poll: RepoPoll = {
    repo,
    counts: ref(lastCounts.get(repo) ?? null),
    members: [dir],
    answeredAt_ms: null,
    inFlight: false,
    again: false,
    timer: setInterval(() => refreshIfDue(poll), FORGE_COUNTS_CHECK_MS),
  };
  polls.set(repo, poll);
  void refreshPoll(poll);
  return poll;
}

function leavePoll(repo: string, dir: string): void {
  const poll = polls.get(repo);
  if (!poll) return;
  const member = poll.members.lastIndexOf(dir);
  if (member >= 0) poll.members.splice(member, 1);
  if (poll.members.length > 0) return;
  clearInterval(poll.timer);
  polls.delete(repo);
}

/** Stop and forget every poll — for a spec that mounts the same repository against another reply. */
export function forgetForgeCounts(): void {
  polls.forEach((poll) => clearInterval(poll.timer));
  polls.clear();
}

/** `repo` is the web URL of the repository the directory's remote resolved to, or null for none. */
export function useForgeCounts(cwd: Readonly<Ref<string | null>>, repo: Readonly<Ref<string | null>>) {
  const joined = shallowRef<{ repo: string; dir: string; poll: RepoPoll } | null>(null);
  // A refresh was asked for in this directory. Kept until the directory changes, so a repository its
  // remote is still being resolved to — or corrected to, from a remembered one — is asked again too.
  let turnEndedHere = false;

  function leave(): void {
    if (joined.value) leavePoll(joined.value.repo, joined.value.dir);
    joined.value = null;
  }

  watch(
    [cwd, repo],
    ([dir, repository], previous) => {
      leave();
      if (dir !== previous?.[0]) turnEndedHere = false;
      if (!dir || !repository) return;
      const poll = joinPoll(repository, dir);
      joined.value = { repo: repository, dir, poll };
      // A poll this join created is already asking; one it joined may have answered before the turn.
      if (turnEndedHere && poll.members.length > 1) void refreshPoll(poll, true);
    },
    { immediate: true },
  );
  onUnmounted(leave);

  const counts = computed(() => joined.value?.poll.counts.value ?? null);
  // Ask now rather than on the poll's schedule; while a lookup is out, once more after it.
  const refresh = async (): Promise<void> => {
    turnEndedHere = cwd.value !== null;
    if (joined.value) await refreshPoll(joined.value.poll, true);
  };
  return { counts, refresh };
}
