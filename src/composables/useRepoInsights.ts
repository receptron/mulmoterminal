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

export function useRepoInsights(repo: Ref<string | null>): RepoInsightsState {
  const report = ref<InsightsReport | null>(null);
  const sync = ref<InsightsSyncStatus>({ state: "idle", error: null });
  const failed = ref(false);
  const loaded = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stopPolling = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function load(name: string): Promise<void> {
    const body = await fetchInsights(name);
    if (repo.value !== name) return;
    loaded.value = true;
    failed.value = body === null;
    if (body === null) return;
    report.value = body.report;
    sync.value = body.sync;
    if (body.sync.state === "syncing") timer = setTimeout(() => void load(name), POLL_MS);
  }

  async function refresh(): Promise<void> {
    const name = repo.value;
    if (name === null) return;
    stopPolling();
    const started = await postSync(name);
    await load(name);
    if (!started) failed.value = true;
  }

  async function open(name: string | null): Promise<void> {
    stopPolling();
    report.value = null;
    loaded.value = false;
    failed.value = false;
    if (name === null) return;
    // What is already stored shows at once; the sync then brings it up to date.
    await load(name);
    await refresh();
  }

  watch(repo, (name) => void open(name), { immediate: true });
  onBeforeUnmount(stopPolling);
  return { report, sync, failed, loaded, refresh };
}
