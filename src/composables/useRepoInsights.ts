// The insights dashboard's data (#4124): read the report, start a sync, and poll while it runs.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import { isInsightsResponse, type InsightsReport, type InsightsResponse, type InsightsSyncStatus } from "../../common/repoInsights";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

// A first walk of a large repo runs for a minute or more; this is how often the view asks.
const POLL_MS = 3_000;

export interface RepoInsightsState {
  report: Ref<InsightsReport | null>;
  sync: Ref<InsightsSyncStatus>;
  failed: Ref<boolean>;
  loaded: Ref<boolean>;
  refresh: () => Promise<void>;
}

/** The report for `repo`, or null when the server did not answer with one. */
async function fetchInsights(repo: string): Promise<InsightsResponse | null> {
  try {
    const res = await fetchWithTimeout(`/api/github/insights?repo=${encodeURIComponent(repo)}`);
    const body: unknown = await res.json();
    return res.ok && isInsightsResponse(body) ? body : null;
  } catch {
    return null;
  }
}

async function postSync(repo: string): Promise<boolean> {
  try {
    const init: RequestInit = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo }) };
    return (await fetchWithTimeout("/api/github/insights/sync", init)).ok;
  } catch {
    return false;
  }
}

const IDLE: InsightsSyncStatus = { state: "idle", error: null };

const sameReport = (shown: InsightsReport | null, fetched: InsightsReport | null): boolean => JSON.stringify(shown) === JSON.stringify(fetched);

export function useRepoInsights(repo: Ref<string | null>): RepoInsightsState {
  const report = ref<InsightsReport | null>(null);
  const sync = ref<InsightsSyncStatus>(IDLE);
  const failed = ref(false);
  const loaded = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Bumped by every open, refresh and unmount: work started under an older one finds it moved after each
  // await, and stops there rather than writing state, posting a sync or scheduling a poll.
  let generation = 0;
  const current = (started: number): boolean => started === generation;
  const stopPolling = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function load(name: string, started: number): Promise<void> {
    const body = await fetchInsights(name);
    if (!current(started)) return;
    loaded.value = true;
    failed.value = body === null;
    // A failed read leaves no sync to wait for: Refresh comes back rather than staying disabled.
    if (body === null) {
      if (sync.value.state === "syncing") sync.value = IDLE;
      return;
    }
    // An unchanged report keeps its object, so the charts are not handed new options on every poll.
    if (!sameReport(report.value, body.report)) report.value = body.report;
    sync.value = body.sync;
    stopPolling();
    if (body.sync.state === "syncing") timer = setTimeout(() => void load(name, started), POLL_MS);
  }

  async function syncThenLoad(name: string, started: number): Promise<void> {
    stopPolling();
    const posted = await postSync(name);
    if (!current(started)) return;
    await load(name, started);
    if (!posted && current(started)) failed.value = true;
  }

  async function open(name: string | null): Promise<void> {
    generation += 1;
    const started = generation;
    stopPolling();
    report.value = null;
    sync.value = IDLE;
    loaded.value = false;
    failed.value = false;
    if (name === null) return;
    // What is already stored shows at once; the sync then brings it up to date.
    await load(name, started);
    if (current(started)) await syncThenLoad(name, started);
  }

  async function refresh(): Promise<void> {
    if (repo.value === null) return;
    // Its own generation, so an earlier request answering late cannot overwrite this one's result.
    generation += 1;
    await syncThenLoad(repo.value, generation);
  }

  watch(repo, (name) => void open(name), { immediate: true });
  onBeforeUnmount(() => {
    generation += 1;
    stopPolling();
  });
  return { report, sync, failed, loaded, refresh };
}
