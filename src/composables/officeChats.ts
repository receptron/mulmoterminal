// Office mode's conversations: starting a new one and going back to an earlier one.
//
// Each conversation is a Claude session in the workspace directory, and each one on screen is a grid
// cell like any other (officeCell.ts). The bar that offers them is drawn by the toolbar, which does
// not hold the grid, so the grid hands its state here once (`bindOfficeGrid`) and the bar reads and
// changes it through `useOfficeChats`.
import { computed, onScopeDispose, ref, shallowRef, type ComputedRef, type Ref } from "vue";
import { newOfficeChat, officeChats, officeHasRoom, openOfficeChat, type OfficeChat, type OfficeChatSource, type UidTaken } from "../components/officeCell";
import type { GridState } from "../components/gridTabs";
import { readResumableList } from "./useDirLists";

export interface Bound {
  state: Ref<GridState>;
  workspace: Ref<string | null>;
  taken: UidTaken;
}

const bound = shallowRef<Bound | null>(null);

/** Called by the grid, once, with the state the conversations live in. */
export function bindOfficeGrid(state: Ref<GridState>, workspace: Ref<string | null>, taken: UidTaken): void {
  const mine = { state, workspace, taken };
  bound.value = mine;
  onScopeDispose(() => {
    if (bound.value === mine) bound.value = null;
  });
}

/** The grid office mode runs in, for the other things its bar offers (officeDocuments.ts). */
export const officeGrid = (): Bound | null => bound.value;

export type OfficeChatsStatus = "loading" | "ready" | "failed";

export interface OfficeChats {
  chats: ComputedRef<OfficeChat[]>;
  status: Ref<OfficeChatsStatus>;
  /** A new conversation, or a free one from the list, can be given a cell. */
  hasRoom: ComputedRef<boolean>;
  /** Read the list again. It is read when asked for, not kept current: it is shown in a menu. */
  load: () => Promise<void>;
  startNew: () => void;
  open: (chat: OfficeChat) => void;
}

export function useOfficeChats(): OfficeChats {
  const rows = ref<OfficeChatSource[]>([]);
  const status = ref<OfficeChatsStatus>("loading");
  let reads = 0;

  async function load(): Promise<void> {
    const dir = bound.value?.workspace.value;
    reads += 1;
    const my = reads;
    status.value = "loading";
    const list = dir ? await readResumableList(dir, "claude") : null;
    if (my !== reads) return;
    rows.value = list?.sessions ?? [];
    status.value = list ? "ready" : "failed";
  }

  const chats = computed(() => {
    const dir = bound.value?.workspace.value;
    return bound.value && dir ? officeChats(rows.value, bound.value.state.value, dir) : [];
  });
  const hasRoom = computed(() => bound.value !== null && bound.value.workspace.value !== null && officeHasRoom(bound.value.state.value));

  function startNew(): void {
    const grid = bound.value;
    const dir = grid?.workspace.value;
    if (grid && dir) grid.state.value = newOfficeChat(grid.state.value, dir, grid.taken);
  }

  function open(chat: OfficeChat): void {
    const grid = bound.value;
    const dir = grid?.workspace.value;
    if (grid && dir) grid.state.value = openOfficeChat(grid.state.value, chat, dir, grid.taken);
  }

  return { chats, status, hasRoom, load, startNew, open };
}
