// The files the pane cell's last reply names, for the strip in the Files pane (#4033). Read when the
// source (session and agent) changes — cleared at once, so the last cell's files are never shown or
// clicked under the next one — and again when that same source's turn ends. The server picks them
// out of the agent's own log and keeps the ones that exist, so all this asks for is the session.
import { ref, watch, type Ref } from "vue";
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
  files: Ref<string[]>;
  refresh: () => Promise<void>;
}

const sourceKey = (source: ReplySource | null): string | null => (source === null ? null : `${source.sessionId}\n${source.agent ?? ""}`);

export function useReplyFiles(source: () => ReplySource | null, status: () => AttentionStatus | null): ReplyFiles {
  const files = ref<string[]>([]);
  const asked = { latest: 0 };

  async function refresh(): Promise<void> {
    const from = source();
    const id = ++asked.latest;
    if (from === null) {
      files.value = [];
      return;
    }
    const params = new URLSearchParams({ session: from.sessionId });
    if (from.agent) params.set("agent", from.agent);
    try {
      const res = await fetchWithTimeout(`/api/transcript/last-turn-files?${params.toString()}`);
      const found = res.ok ? replyFilesOf(await res.json()).filter(isPaneViewable) : [];
      if (id === asked.latest) files.value = found;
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
        files.value = [];
        void refresh();
        return;
      }
      if (turnEnded(before, after)) void refresh();
    },
    { immediate: true },
  );
  return { files, refresh };
}
