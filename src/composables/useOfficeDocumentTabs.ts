// The office's document tabs (plans/feat-office-document-tabs.md): the strip's state, and choosing or
// closing a tab. The tabs themselves follow from the grid and the documents list
// (components/officeDocumentTabs.ts); this keeps the list current.
import { computed, ref, watch, type ComputedRef } from "vue";
import type { OfficeDocumentRow } from "../../common/officeDocuments";
import type { AttentionStatus } from "../components/attentionStatus";
import { officeDocumentTabs, shownAfterClosing, type OfficeDocumentTab } from "../components/officeDocumentTabs";
import { enterOffice, officeCells, officeShownUid } from "../components/officeCell";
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

export interface OfficeDocumentTabsInputs {
  /** Each cell's status by uid, background work counted as not working: a turn ending in an office
   *  conversation may have made a document. */
  statuses: () => Readonly<Record<number, AttentionStatus | null>>;
  /** Whether the strip is on screen; the list is read only then. */
  active: () => boolean;
  /** The user chose a conversation: what the office decides to show at its start must not replace it. */
  onChoose: () => void;
}

export function useOfficeDocumentTabs({ statuses, active, onChoose }: OfficeDocumentTabsInputs): OfficeDocumentTabs {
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
  const officeUids = computed(() => (workspace.value ? officeCells(cells.value, workspace.value).map((cell) => cell.uid) : []));
  const officeStatuses = computed(() => new Map(officeUids.value.map((uid) => [uid, statuses()[uid] ?? null] as const)));

  watch([active, () => [...officeUids.value].sort((a, b) => a - b).join(","), officeDocumentsChanges, officeOpens], () => void load(), { immediate: true });
  watch(officeStatuses, (after, before) => {
    if ([...after].some(([uid, status]) => turnEnded(before?.get(uid) ?? null, status))) void load();
  });

  const tabs = computed(() => (workspace.value ? officeDocumentTabs(cells.value, workspace.value, docs.value, officeOpenedIn()) : []));
  const shownUid = computed(() => {
    const grid = officeGrid();
    return grid && workspace.value ? officeShownUid(grid.state.value, workspace.value) : null;
  });

  function choose(uid: number): void {
    onChoose();
    select(uid);
  }

  function select(uid: number): void {
    const grid = officeGrid();
    if (grid && grid.state.value.expanded !== uid) grid.state.value = { ...grid.state.value, expanded: uid };
  }

  // The grid's own choice after closing the enlarged cell is its neighbour, which can be any terminal.
  function close(uid: number): void {
    onChoose();
    const grid = officeGrid();
    const dir = workspace.value;
    if (!grid || !dir) return;
    const wasShown = uid === shownUid.value;
    const next = wasShown ? shownAfterClosing(tabs.value, uid) : null;
    if (next !== null) select(next);
    grid.close(uid);
    if (wasShown && next === null) grid.state.value = enterOffice(grid.state.value, dir);
  }

  return { tabs, shownUid, select: choose, close };
}
