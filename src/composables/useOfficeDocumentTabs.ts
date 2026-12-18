// The office's document tabs (plans/feat-office-document-tabs.md): the strip's state, and choosing or
// closing a tab. The tabs themselves follow from the grid and the documents list
// (components/officeDocumentTabs.ts); this keeps the list current.
import { computed, ref, watch, type ComputedRef } from "vue";
import type { OfficeDocumentRow } from "../../common/officeDocuments";
import type { AttentionStatus } from "../components/attentionStatus";
import { officeDocumentTabs, type OfficeDocumentTab } from "../components/officeDocumentTabs";
import { officeSessionIds, officeShownUid } from "../components/officeCell";
import { officeGrid } from "./officeChats";
import { officeDocumentsChanges } from "./officeChatStart";
import { readDocuments } from "./officeDocuments";
import { turnEnded } from "./replyFilesRefresh";
import { officeOpenedIn, officeOpens } from "./officeOpenedIn";

export interface OfficeDocumentTabs {
  tabs: ComputedRef<OfficeDocumentTab[]>;
  /** The tab whose conversation is on screen, if any. */
  shownUid: ComputedRef<number | null>;
  select: (uid: number) => void;
  close: (uid: number) => void;
}

/**
 * `statuses` is each cell's status by uid: a turn ending in an office conversation may have made a document.
 * `active` is whether the strip is on screen; the list is read only then.
 */
export function useOfficeDocumentTabs(statuses: () => Readonly<Record<number, AttentionStatus>>, active: () => boolean): OfficeDocumentTabs {
  const docs = ref<OfficeDocumentRow[]>([]);
  let reads = 0;
  async function load(): Promise<void> {
    if (!active()) return;
    const my = ++reads;
    const rows = await readDocuments();
    if (my === reads && rows) docs.value = rows;
  }

  const workspace = computed(() => officeGrid()?.workspace.value ?? null);
  const cells = computed(() => officeGrid()?.state.value.cells ?? []);
  const officeUids = computed(() => {
    const dir = workspace.value;
    if (!dir) return [];
    const sessions = new Set(officeSessionIds(cells.value, dir));
    return cells.value.flatMap((cell) => (cell.session && sessions.has(cell.session) ? [cell.uid] : []));
  });
  const officeStatuses = computed(() => new Map(officeUids.value.map((uid) => [uid, statuses()[uid] ?? null] as const)));

  watch([active, () => officeUids.value.join(","), officeDocumentsChanges, officeOpens], () => void load(), { immediate: true });
  watch(officeStatuses, (after, before) => {
    if ([...after].some(([uid, status]) => turnEnded(before?.get(uid) ?? null, status))) void load();
  });

  const tabs = computed(() => (workspace.value ? officeDocumentTabs(cells.value, workspace.value, docs.value, officeOpenedIn()) : []));
  const shownUid = computed(() => {
    const grid = officeGrid();
    return grid && workspace.value ? officeShownUid(grid.state.value, workspace.value) : null;
  });

  function select(uid: number): void {
    const grid = officeGrid();
    if (grid && grid.state.value.expanded !== uid) grid.state.value = { ...grid.state.value, expanded: uid };
  }

  function close(uid: number): void {
    officeGrid()?.close(uid);
  }

  return { tabs, shownUid, select, close };
}
