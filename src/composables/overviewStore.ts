// The overview (#4225) as last read: one copy, for the toolbar's count and the screen.
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { ASK_QUESTION_CHANNEL } from "../../common/askQuestion";
import { ASKED_CHANNEL } from "../../common/askUser";
import { needsUser } from "../../common/issueQueue";
import { readOverviewBody, type Overview } from "../../common/overview";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { keepDraftsOf } from "./askedAnswer";
import { usePollWhileVisible } from "./usePollWhileVisible";
import { usePubSub } from "./usePubSub";

export const OVERVIEW_POLL_MS = 15_000;
// Many sessions move at once; one read answers for all of them.
export const OVERVIEW_EVENT_DELAY_MS = 700;

const current = shallowRef<Overview | null>(null);
const failed = ref(false);
const areIssuesUnread = ref(false);
let isReading = false;
/** Those who asked since the last read began. */
let asked: (() => void)[] = [];
/** Those who wait for a list that could be read. */
let waitingForList: (() => void)[] = [];

export const overview = computed(() => current.value);
export const issuesForUser = computed(() => (current.value?.issues ?? []).filter(needsUser));
/** Everything that needs the user: the sessions stopped on them, and the issues that wait for their word. */
export const waitingCount = computed(() => (current.value?.waiting.length ?? 0) + issuesForUser.value.length);
/** The questions were read and the issues were not: those of the last time are shown, and the count may leave some out. */
export const issuesUnread = computed(() => areIssuesUnread.value);
export const overviewFailed = computed(() => failed.value);

async function fetchOverview(): Promise<Overview | null> {
  try {
    const res = await fetchWithTimeout("/api/overview");
    return res.ok ? readOverviewBody(await jsonBody(res)) : null;
  } catch {
    return null;
  }
}

function show(read: Overview): void {
  areIssuesUnread.value = read.issues === null;
  current.value = { ...read, issues: read.issues ?? current.value?.issues ?? null };
  keepDraftsOf(new Set(read.waiting.flatMap(({ asked }) => (asked ? [asked.id] : []))));
}

// A failed read keeps what was shown, and says it failed.
async function readUntilSettled(): Promise<void> {
  isReading = true;
  while (asked.length > 0) {
    const [askers, waiters] = [asked, waitingForList];
    [asked, waitingForList] = [[], []];
    const read = await fetchOverview();
    failed.value = read === null;
    if (read !== null) show(read);
    const isListRead = read !== null && read.issues !== null;
    if (!isListRead) waitingForList.push(...waiters);
    [...askers, ...(isListRead ? waiters : [])].forEach((tell) => tell());
  }
  isReading = false;
}

/** Read it again. One read at a time: a call during one is answered by one more read after it, so a
 *  steady stream of them can neither pile up nor keep an answer from being shown. Resolves once a read that began
 *  after the call is over, whether it could be read or not. */
export function refreshOverview(): Promise<void> {
  const answered = new Promise<void>((resolve) => asked.push(resolve));
  if (!isReading) void readUntilSettled();
  return answered;
}

/** The same, but over only once the list could be read, by this read or by a later one. */
export function listReadAgain(): Promise<void> {
  const read = new Promise<void>((resolve) => waitingForList.push(resolve));
  void refreshOverview();
  return read;
}

/** Keeps the overview current while the caller is mounted. Called once, by the toolbar. */
export function useOverviewFeed(): void {
  usePollWhileVisible(() => void refreshOverview(), OVERVIEW_POLL_MS);
  const { subscribe } = usePubSub();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The first event starts the wait and later ones join it, so a steady stream cannot hold the read off.
  const refreshSoon = (): void => {
    timer ??= setTimeout(() => {
      timer = undefined;
      if (document.visibilityState === "visible") void refreshOverview();
    }, OVERVIEW_EVENT_DELAY_MS);
  };
  const unsubscribers: (() => void)[] = [];
  onMounted(() => unsubscribers.push(...["sessions", ASK_QUESTION_CHANNEL, ASKED_CHANNEL].map((channel) => subscribe(channel, refreshSoon))));
  onUnmounted(() => {
    unsubscribers.forEach((off) => off());
    clearTimeout(timer);
  });
}
