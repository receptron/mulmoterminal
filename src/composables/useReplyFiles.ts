// The files the pane cell's last reply names, for the strip in the Files pane (#4033). Read when the
// cell's session changes and again when its turn ends; the server picks them out of the agent's own
// log and keeps the ones that exist, so all this asks for is the session.
import { ref, watch, type Ref } from "vue";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { isRecord } from "../../common/isRecord";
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

const filesOf = (data: unknown): string[] =>
  isRecord(data) && Array.isArray(data.files) ? data.files.filter((file): file is string => typeof file === "string" && isPaneViewable(file)) : [];

export function useReplyFiles(source: () => ReplySource | null, status: () => AttentionStatus | null): ReplyFiles {
  const files = ref<string[]>([]);
  let asked = 0;

  async function refresh(): Promise<void> {
    const from = source();
    const id = ++asked;
    if (from === null) {
      files.value = [];
      return;
    }
    const params = new URLSearchParams({ session: from.sessionId });
    if (from.agent) params.set("agent", from.agent);
    try {
      const res = await fetchWithTimeout(`/api/transcript/last-turn-files?${params.toString()}`);
      const found = res.ok ? filesOf(await res.json()) : [];
      if (id === asked) files.value = found;
    } catch {
      // Offline or restarting: the strip keeps what it showed until the next turn ends.
    }
  }

  watch(
    () => source()?.sessionId ?? null,
    () => void refresh(),
    { immediate: true },
  );
  watch(status, (after, before) => {
    if (turnEnded(before ?? null, after)) void refresh();
  });
  return { files, refresh };
}
