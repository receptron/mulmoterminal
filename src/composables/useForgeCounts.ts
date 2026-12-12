// The open issue / pull request counts of the repository a cell's directory belongs to. Asked only
// while `enabled` (the directory's remote is on a forge we can address), again on a cwd change, and
// on a slow tick — the server caches per repository for the same span, so a faster tick buys nothing.
import { ref, watch, type Ref } from "vue";
import { isForgeCounts, type ForgeCounts } from "../../common/forgeCounts";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { usePollWhileVisible } from "./usePollWhileVisible";

export const FORGE_COUNTS_POLL_MS = 5 * 60_000;

const countsOf = (body: unknown): ForgeCounts | null => (isRecord(body) && isForgeCounts(body.counts) ? body.counts : null);

async function fetchCounts(dir: string): Promise<ForgeCounts | null> {
  const res = await fetchWithTimeout(
    "/api/forge-counts",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  return res.ok ? countsOf(await res.json()) : null;
}

export function useForgeCounts(cwd: Readonly<Ref<string | null>>, enabled: Readonly<Ref<boolean>>) {
  const counts = ref<ForgeCounts | null>(null);
  let req = 0; // request token: a late answer for a previous directory must not land

  async function refresh(): Promise<void> {
    const my = ++req;
    const dir = cwd.value;
    if (!dir || !enabled.value) {
      counts.value = null;
      return;
    }
    try {
      const next = await fetchCounts(dir);
      if (my === req) counts.value = next;
    } catch {
      // keep the last value; the next tick retries
    }
  }

  // A previous repository's numbers must not sit beside the next directory's path while it is asked.
  watch(cwd, () => (counts.value = null));
  watch([cwd, enabled], () => void refresh());
  usePollWhileVisible(() => void refresh(), FORGE_COUNTS_POLL_MS);
  return { counts, refresh };
}
