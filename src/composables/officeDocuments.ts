// Office mode's documents: the list the user comes back to, and opening one into a conversation
// that is told what it is about (server/office/documents.ts).
import { ref, watch, type Ref } from "vue";
import { OFFICE_DOCUMENTS_ROUTE, officeDocumentRows, officeVersionRows, type OfficeDocumentRow, type OfficeVersionRow } from "../../common/officeDocuments";
import { newOfficeChat, officeCellUid, officeHasRoom, officeSessionIds } from "../components/officeCell";
import type { GridState } from "../components/gridTabs";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeGrid, type Bound } from "./officeChats";
import { readResumableList } from "./useDirLists";
import { officeDocumentsChanged } from "./officeChatStart";

export type OfficeDocumentsStatus = "loading" | "ready" | "failed";

const HTTP_NOT_FOUND = 404;

// How long a new conversation is given to get its session before the document is not opened in it.
const SESSION_WAIT_MS = 30_000;

const sessionOfCell = (state: GridState, uid: number): string | null | undefined => state.cells.find((cell) => cell.uid === uid)?.session;

/** The session cell `uid` gets, once it has one. Null when the cell goes first, or time runs out. */
function sessionWhenKnown(state: Ref<GridState>, uid: number): Promise<string | null> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = watch(
      () => sessionOfCell(state.value, uid),
      (session) => {
        if (session === null) return;
        if (timer !== null) clearTimeout(timer);
        queueMicrotask(() => stop());
        resolve(session ?? null);
      },
      { immediate: true },
    );
    timer = setTimeout(() => {
      stop();
      resolve(null);
    }, SESSION_WAIT_MS);
  });
}

/** The conversation on screen, when nothing has been said in it and it is about no document yet:
 *  the one a document can be opened in without starting another. */
async function unusedCurrentSession(grid: Bound, dir: string, documents: readonly OfficeDocumentRow[]): Promise<string | null> {
  const state = grid.state.value;
  const uid = state.expanded;
  if (
    uid === null ||
    officeCellUid(
      state.cells.filter((cell) => cell.uid === uid),
      dir,
    ) === null
  )
    return null;
  const session = sessionOfCell(state, uid);
  if (!session || documents.some((doc) => doc.sessions.includes(session))) return null;
  const written = await readResumableList(dir, "claude");
  // Unread is not "unwritten": a new conversation is the safe answer.
  if (!written) return null;
  return written.sessions.some((row) => row.id === session || row.runningKey === session) ? null : session;
}

/** Bring a conversation already on screen for the document to the front, and answer its session.
 *  Only one office mode shows as a chat: a document another agent's cell presented is about that
 *  session too, and enlarging that cell would show a terminal. */
function showOpenConversation(grid: Bound, dir: string, doc: OfficeDocumentRow): string | null {
  const office = new Set(officeSessionIds(grid.state.value.cells, dir));
  const cell = grid.state.value.cells.find((existing) => existing.session !== null && office.has(existing.session) && doc.sessions.includes(existing.session));
  if (!cell?.session) return null;
  if (grid.state.value.expanded !== cell.uid) grid.state.value = { ...grid.state.value, expanded: cell.uid };
  return cell.session;
}

async function newConversation(grid: Bound, dir: string): Promise<string | null> {
  const placed = newOfficeChat(grid.state.value, dir);
  if (placed === grid.state.value || placed.expanded === null) return null;
  grid.state.value = placed;
  return sessionWhenKnown(grid.state, placed.expanded);
}

async function post(path: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return res.ok;
  } catch {
    return false;
  }
}

export type OpenOutcome = "opened" | "shown" | "full" | "failed";

export function useOfficeDocuments() {
  const documents = ref<OfficeDocumentRow[]>([]);
  const status = ref<OfficeDocumentsStatus>("loading");

  async function load(): Promise<void> {
    try {
      const res = await fetchWithTimeout(OFFICE_DOCUMENTS_ROUTE);
      if (!res.ok) throw new Error(`GET ${OFFICE_DOCUMENTS_ROUTE} answered ${res.status}`);
      documents.value = officeDocumentRows(await res.json());
      status.value = "ready";
    } catch (err) {
      console.warn("[office] could not read the documents:", err);
      status.value = "failed";
    }
  }

  /** Show the document beside a conversation about it: one already on screen, else a fresh one. */
  async function open(doc: OfficeDocumentRow): Promise<OpenOutcome> {
    const grid = officeGrid();
    const dir = grid?.workspace.value;
    if (!grid || !dir) return "failed";
    const openIn = (session: string): Promise<boolean> => post(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/open`, { sessionId: session });
    // A conversation can be about several documents: its pane is still to be shown this one.
    const shown = showOpenConversation(grid, dir, doc);
    if (shown) return (await openIn(shown)) ? "shown" : "failed";
    // The workspace arrives with the config, which can be read again while anything is awaited.
    const stillOn = (): boolean => grid.workspace.value === dir;
    const unused = await unusedCurrentSession(grid, dir, documents.value);
    if (!stillOn()) return "failed";
    if (!unused && !officeHasRoom(grid.state.value)) return "full";
    const session = unused ?? (await newConversation(grid, dir));
    if (!session || !stillOn()) return "failed";
    if (!(await openIn(session))) return "failed";
    // The conversation is about the document from here: where it begins can say so (officeChatStart.ts).
    officeDocumentsChanged();
    return "opened";
  }

  /** Take the document off the list on the server (its file stays), and off this list. A document
   *  the server no longer has is gone already: that counts as done. */
  async function remove(doc: OfficeDocumentRow): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== HTTP_NOT_FOUND) return false;
    } catch {
      return false;
    }
    documents.value = documents.value.filter((each) => each.id !== doc.id);
    return true;
  }

  /** The versions kept of `doc`, newest first, or null when they could not be read. */
  async function versions(doc: OfficeDocumentRow): Promise<OfficeVersionRow[] | null> {
    try {
      const res = await fetchWithTimeout(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/versions`);
      return res.ok ? officeVersionRows(await res.json()) : null;
    } catch {
      return null;
    }
  }

  /** Write version `n` back to the document's file. The list is read again, so the row shows the change. */
  async function restore(doc: OfficeDocumentRow, n: number): Promise<boolean> {
    const restored = await post(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/versions/${n}/restore`, {});
    if (restored) await load();
    return restored;
  }

  return { documents, status, load, open, remove, versions, restore };
}
