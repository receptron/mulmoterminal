// The overview (#4225) as last read: one copy, for the toolbar's count and the screen.
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { ASK_QUESTION_CHANNEL } from "../../common/askQuestion";
import { readOverviewBody, type Overview } from "../../common/overview";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { usePollWhileVisible } from "./usePollWhileVisible";
import { usePubSub } from "./usePubSub";

export const OVERVIEW_POLL_MS = 15_000;
// Many sessions move at once; one read answers for all of them.
export const OVERVIEW_EVENT_DELAY_MS = 700;

const current = shallowRef<Overview | null>(null);
const failed = ref(false);
let latestRead = 0;

export const overview = computed(() => current.value);
export const overviewFailed = computed(() => failed.value);

async function fetchOverview(): Promise<Overview | null> {
  try {
    const res = await fetchWithTimeout("/api/overview");
    return res.ok ? readOverviewBody(await jsonBody(res)) : null;
  } catch {
    return null;
  }
}

/** Read it again. A failed read keeps what was shown, and says it failed. */
export async function refreshOverview(): Promise<void> {
  const readNumber = ++latestRead;
  const read = await fetchOverview();
  if (readNumber !== latestRead) return;
  failed.value = read === null;
  if (read !== null) current.value = read;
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
      void refreshOverview();
    }, OVERVIEW_EVENT_DELAY_MS);
  };
  const unsubscribers: (() => void)[] = [];
  onMounted(() => unsubscribers.push(...["sessions", ASK_QUESTION_CHANNEL].map((channel) => subscribe(channel, refreshSoon))));
  onUnmounted(() => {
    unsubscribers.forEach((off) => off());
    clearTimeout(timer);
  });
}
