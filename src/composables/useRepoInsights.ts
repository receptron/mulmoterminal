// The insights dashboard's data (#4124): read the report, start a sync when one is due, and poll while it runs.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import { isInsightsResponse, type InsightsReport, type InsightsResponse, type InsightsSyncStatus } from "../../common/repoInsights";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { lastInsightsReport } from "./githubLastKnown";
import { repoIdentity } from "../../common/repoEntry";
import { insightsSyncDue } from "./insightsSyncDue";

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

// At most one poll waiting at a time.
function pollTimer(): { after: (delay_ms: number, run: () => void) => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    after: (delay_ms, run) => {
      timer = setTimeout(run, delay_ms);
    },
    stop: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

// What this page last had for the repo shows at once, before the server is asked again.
function shownOnOpen(name: string | null): { report: InsightsReport | null; loaded: boolean } {
  const shown = name === null ? undefined : lastInsightsReport.get(repoIdentity(name));
  return { report: shown ?? null, loaded: shown !== undefined };
}

export function useRepoInsights(repo: Ref<string | null>): RepoInsightsState {
  const report = ref<InsightsReport | null>(null);
  const sync = ref<InsightsSyncStatus>(IDLE);
  const failed = ref(false);
  const loaded = ref(false);
  const poll = pollTimer();
  // Bumped by every open, refresh and unmount: work started under an older one finds it moved after each
  // await, and stops there rather than writing state, posting a sync or scheduling a poll.
  let generation = 0;
  const current = (started: number): boolean => started === generation;
  const stopPolling = poll.stop;

  /** The server's answer as shown, or null when the read failed or was overtaken. */
  async function load(name: string, started: number): Promise<InsightsResponse | null> {
    const remember = lastInsightsReport.setterFor(repoIdentity(name));
    const body = await fetchInsights(name);
    if (!current(started)) return null;
    loaded.value = true;
    failed.value = body === null;
    // A failed read leaves no sync to wait for: Refresh comes back rather than staying disabled.
    if (body === null) {
      if (sync.value.state === "syncing") sync.value = IDLE;
      return null;
    }
    remember(body.report);
    // An unchanged report keeps its object, so the charts are not handed new options on every poll.
    if (!sameReport(report.value, body.report)) report.value = body.report;
    sync.value = body.sync;
    stopPolling();
    if (body.sync.state === "syncing") poll.after(POLL_MS, () => void load(name, started));
    return body;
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
    const shown = shownOnOpen(name);
    report.value = shown.report;
    sync.value = IDLE;
    loaded.value = shown.loaded;
    failed.value = false;
    if (name === null) return;
    // What is stored on the server shows next; a sync then brings it up to date, unless one just did.
    const body = await load(name, started);
    if (current(started) && (body === null || insightsSyncDue(body.report, body.sync, Date.now()))) await syncThenLoad(name, started);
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
