// The files the pane cell's last reply names, for the strip in the Files pane (#4033). Read when the
// source (session and agent) changes — cleared at once, so the last cell's files are never shown or
// clicked under the next one — and again when that same source's turn ends. The server picks them
// out of the agent's own log and keeps the ones that exist, so all this asks for is the session.
import { computed, reactive, ref, watch, type Ref } from "vue";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { replyFilesOf } from "../../common/replyFiles";
import { isPaneViewable } from "./terminalFilePathLinkProvider";
import { turnEnded } from "./replyFilesRefresh";
import type { AttentionStatus } from "../components/attentionStatus";

export interface ReplySource {
  sessionId: string;
  agent: string | null;
}

export interface ReplyFiles {
  files: Readonly<Ref<string[]>>;
  refresh: () => Promise<void>;
}

const sourceKey = (source: ReplySource | null): string | null => (source === null ? null : `${source.sessionId}\n${source.agent ?? ""}`);

// One answer per source for every reader, so the strip's refresh and the header's mark (#4065) never
// disagree: the newest read asked for wins, whichever reader asked and whichever lands first.
const latestBySource = reactive(new Map<string, { issued: number; files: string[] }>());
// The newest read asked for each source: only its answer is published, so an older read landing
// while a newer one is pending, or after it failed, never shows the previous turn's files.
const newestAskedBySource = new Map<string, number>();
const readCounter = { issued: 0 };

export function useReplyFiles(source: () => ReplySource | null, status: () => AttentionStatus | null): ReplyFiles {
  // Only an answer read after this reader last switched source counts, so a read for an earlier visit
  // to the same cell that lands late is never shown as this visit's.
  const answeredAfter = ref(Number.POSITIVE_INFINITY);
  const files = computed(() => {
    const key = sourceKey(source());
    const latest = key === null ? undefined : latestBySource.get(key);
    return latest !== undefined && latest.issued > answeredAfter.value ? latest.files : [];
  });

  async function refresh(): Promise<void> {
    const from = source();
    const key = sourceKey(from);
    if (from === null || key === null) return;
    const issued = ++readCounter.issued;
    newestAskedBySource.set(key, issued);
    const params = new URLSearchParams({ session: from.sessionId });
    if (from.agent) params.set("agent", from.agent);
    try {
      const res = await fetchWithTimeout(`/api/transcript/last-turn-files?${params.toString()}`);
      const found = res.ok ? replyFilesOf(await res.json()).filter(isPaneViewable) : [];
      if (newestAskedBySource.get(key) === issued) latestBySource.set(key, { issued, files: found });
    } catch {
      // Offline or restarting: the strip keeps what this same source showed until the next read.
    }
  }

  // One watch over both, so a cell switch that also ends a turn reads once, not twice.
  watch(
    () => [sourceKey(source()), status()] as const,
    ([key, after], previous) => {
      const [previousKey, before] = previous ?? [undefined, null];
      if (key !== previousKey) {
        answeredAfter.value = readCounter.issued;
        void refresh();
        return;
      }
      if (turnEnded(before, after)) void refresh();
    },
    { immediate: true },
  );
  return { files, refresh };
}
