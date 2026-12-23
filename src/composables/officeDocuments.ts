// Office mode's documents: the list the user comes back to, and opening one into a conversation
// that is told what it is about (server/office/documents.ts).
import { ref, watch, type Ref } from "vue";
import {
  OFFICE_DOCUMENTS_ROUTE,
  officeConversationsOf,
  officeDocumentRows,
  officeVersionRows,
  type OfficeConversations,
  type OfficeDocumentRow,
  type OfficeVersionRow,
} from "../../common/officeDocuments";
import { chatHolder, newOfficeChat, officeCells, officeCellUid, officeHasRoom, officeShownUid, openOfficeChat } from "../components/officeCell";
import type { Cell, GridState } from "../components/gridTabs";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeGrid, type Bound } from "./officeChats";
import { readResumableList, readSessionOccupancy } from "./useDirLists";
import { officeDocumentsChanged } from "./officeChatStart";
import { heldChatDraft, holdChatDraft } from "./chatDrafts";
import { isRecord } from "../../common/isRecord";
import { noteOpenedIn } from "./officeOpenedIn";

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

/** The office conversations on screen that are about the document, in grid order. Only one office
 *  mode shows as a chat: a document another agent's cell presented is about that session too, and
 *  enlarging that cell would show a terminal. */
function cellsAbout(grid: Bound, dir: string, doc: OfficeDocumentRow): { uid: number; session: string }[] {
  return officeCells(grid.state.value.cells, dir).flatMap((cell) => (doc.sessions.includes(cell.session) ? [{ uid: cell.uid, session: cell.session }] : []));
}

function enlarge(grid: Bound, uid: number): void {
  if (grid.state.value.expanded !== uid) grid.state.value = { ...grid.state.value, expanded: uid };
}

/** Bring a conversation already on screen for the document to the front, and answer its session:
 *  `preferred` when it is one of them, else the first. */
function showOpenConversation(grid: Bound, dir: string, doc: OfficeDocumentRow, preferred: string | null): string | null {
  const about = cellsAbout(grid, dir, doc);
  const cell = about.find((each) => each.session === preferred) ?? about[0];
  if (!cell) return null;
  enlarge(grid, cell.uid);
  return cell.session;
}

/** Which conversation opening the document goes back to, and which are closed. A host that cannot
 *  say (an older one, a failed read) closes nothing and goes back to nothing that is not on screen. */
async function conversationsAbout(doc: OfficeDocumentRow): Promise<OfficeConversations> {
  try {
    const res = await fetchWithTimeout(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/conversations`);
    return (res.ok ? officeConversationsOf(await res.json()) : null) ?? { open: null, closed: [] };
  } catch {
    return { open: null, closed: [] };
  }
}

/** Take the closed conversations about the document off the screen, as closing their cells by hand
 *  would: the session ends with the cell. Each stays in the list of chats, to be resumed from there. */
function closeClosed(grid: Bound, dir: string, doc: OfficeDocumentRow, closed: readonly string[]): void {
  const gone = cellsAbout(grid, dir, doc).filter((cell) => closed.includes(cell.session));
  for (const cell of gone) grid.close(cell.uid);
}

type WentBack = { session: string; outcome: "opened" | "shown" };

/** The conversation in `cell` on screen, or null when it is not one of the office's own. */
function shownIn(grid: Bound, dir: string, cell: Cell): WentBack | null {
  const [chat] = officeCells([cell], dir);
  if (!chat) return null;
  enlarge(grid, chat.uid);
  return { session: chat.session, outcome: "shown" };
}

/** Go back to the conversation `session`: in the cell it has, else resumed in one of its own. The cell is looked for once the
 *  server has answered, as it can have come meanwhile. Null when that cell is not one of the office's own, when another window
 *  holds the conversation, when who holds it cannot be read, or when the grid is full: `open` finds the document another
 *  conversation. Null as well once `stopped` answers, which `open` asks again. */
async function wentBackTo(grid: Bound, dir: string, session: string, stopped: Stopped): Promise<WentBack | null> {
  const held = await readSessionOccupancy(session);
  if (stopped()) return null;
  const holder = chatHolder(grid.state.value.cells, session, held?.runningKey);
  if (holder) return shownIn(grid, dir, holder);
  if (!held || held.attached) return null;
  const chat = { id: held.runningKey ?? session, title: "", mtime: null, account: null, state: "free" as const, uid: null };
  const placed = openOfficeChat(grid.state.value, chat, dir);
  if (placed === grid.state.value || placed.expanded === null) return null;
  grid.state.value = placed;
  const running = await sessionWhenKnown(grid.state, placed.expanded);
  return running ? { session: running, outcome: "opened" } : null;
}

async function newConversation(grid: Bound, dir: string): Promise<string | null> {
  const placed = newOfficeChat(grid.state.value, dir);
  if (placed === grid.state.value || placed.expanded === null) return null;
  grid.state.value = placed;
  return sessionWhenKnown(grid.state, placed.expanded);
}

async function post(path: string, body: unknown): Promise<Response | null> {
  try {
    const res = await fetchWithTimeout(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** When the server showed the document. A server that does not say, one from before it did, leaves it to the time of the answer. */
async function shownAtOf(res: Response): Promise<number | undefined> {
  const answer: unknown = await res.json().catch(() => null);
  return isRecord(answer) && typeof answer.shownAt === "number" ? answer.shownAt : undefined;
}

/** `dropped`: the user left before the document was opened in a conversation. */
export type OpenOutcome = "opened" | "shown" | "full" | "failed" | "dropped";

/** Why opening goes no further, or null while it does. Asked after each wait, before anything in the grid is changed. */
type Stopped = () => "failed" | "dropped" | null;

/** The workspace arrives with the config, which can be read again while anything is awaited; `wanted` says no once the user left. */
const stoppedWhen =
  (grid: Bound, dir: string, wanted: () => boolean): Stopped =>
  () => {
    if (grid.workspace.value !== dir) return "failed";
    return wanted() ? null : "dropped";
  };

/** The document in a conversation nothing has been said in: the one on screen when it is unused,
 *  else a new one. */
async function openInNew(
  grid: Bound,
  dir: string,
  openIn: (session: string) => Promise<boolean>,
  documents: readonly OfficeDocumentRow[],
  stopped: Stopped,
): Promise<OpenOutcome> {
  const unused = await unusedCurrentSession(grid, dir, documents);
  const stop = stopped();
  if (stop) return stop;
  if (!unused && !officeHasRoom(grid.state.value)) return "full";
  const session = unused ?? (await newConversation(grid, dir));
  // Not `stopped`: a conversation started for the document would be left empty, and its card takes no screen (`mayEnlargeTile`).
  if (!session || grid.workspace.value !== dir) return "failed";
  if (!(await openIn(session))) return "failed";
  // The conversation is about the document from here: where it begins can say so (officeChatStart.ts).
  officeDocumentsChanged();
  return "opened";
}

/** Whether the conversation on screen is one that is still starting: it has no session yet, so
 *  nothing has been said in it. */
function currentIsStarting(grid: Bound, dir: string): boolean {
  const state = grid.state.value;
  const uid = officeShownUid(state, dir);
  return uid !== null && sessionOfCell(state, uid) === null;
}

/** A conversation to ask for something new in: the one on screen when nothing has been said in it
 *  and it is about no document, else a new one. Nothing is started when the grid is full, or when
 *  the grid is not there: the conversation on screen is what the user is taken to. Nor once
 *  `wanted` says no: the list is read first, and the user may have left for the terminals by then,
 *  where a conversation added and enlarged is not what they are looking at. */
async function startNewConversation(documents: readonly OfficeDocumentRow[], wanted: () => boolean): Promise<void> {
  const grid = officeGrid();
  const dir = grid?.workspace.value;
  if (!grid || !dir || currentIsStarting(grid, dir)) return;
  const unused = await unusedCurrentSession(grid, dir, documents);
  if (unused || grid.workspace.value !== dir || !wanted() || currentIsStarting(grid, dir)) return;
  grid.state.value = newOfficeChat(grid.state.value, dir);
}

/** The documents the server lists, or null when they could not be read. */
export async function readDocuments(): Promise<OfficeDocumentRow[] | null> {
  try {
    const res = await fetchWithTimeout(OFFICE_DOCUMENTS_ROUTE);
    if (!res.ok) throw new Error(`GET ${OFFICE_DOCUMENTS_ROUTE} answered ${res.status}`);
    return officeDocumentRows(await res.json());
  } catch (err) {
    console.warn("[office] could not read the documents:", err);
    return null;
  }
}

// The request waiting for each cell that has no session yet. One per cell: a second example chosen
// before the session came is the one meant, and takes the first one's place.
const waitingRequests = new Map<number, string>();

/** Put `request` in the message box of the conversation in cell `uid`, once it has a session.
 *  Something already written there stays: it is the user's, and the request is only an example. */
async function requestInCell(grid: Bound, uid: number, request: string): Promise<void> {
  const already = waitingRequests.has(uid);
  waitingRequests.set(uid, request);
  if (already) return;
  const session = await sessionWhenKnown(grid.state, uid);
  const latest = waitingRequests.get(uid);
  waitingRequests.delete(uid);
  if (session && latest !== undefined && heldChatDraft(session) === "") holdChatDraft(session, latest);
}

/** `ready`: a conversation is on screen with the request in its message box, or will be as soon
 *  as it has a session. `full`: no room for the conversation it needs. `dropped`: not wanted any
 *  more, or there is no office to start it in. */
export type RequestOutcome = "ready" | "full" | "dropped";

/** Start on `request`, an example chosen in a place of the office: it is put in the message box of
 *  a conversation nothing has been said in, for the user to change and send. That is the one on
 *  screen when it is unused, about no document and has nothing written in its box, else a new one.
 *
 *  `known` is the list of documents when the caller has it; it is read otherwise, and a list that
 *  cannot be read reuses nothing: the conversation on screen may be about a document. */
export async function startOfficeRequest(request: string, wanted: () => boolean = () => true, known?: readonly OfficeDocumentRow[]): Promise<RequestOutcome> {
  const grid = officeGrid();
  const dir = grid?.workspace.value;
  if (!grid || !dir) return "dropped";
  const documents = known ?? (await readDocuments());
  const unused = documents ? await unusedCurrentSession(grid, dir, documents) : null;
  if (grid.workspace.value !== dir || !wanted()) return "dropped";
  if (unused && heldChatDraft(unused) === "") {
    holdChatDraft(unused, request);
    return "ready";
  }
  const starting = currentIsStarting(grid, dir) ? officeShownUid(grid.state.value, dir) : null;
  if (starting === null && !officeHasRoom(grid.state.value)) return "full";
  const placed = starting === null ? newOfficeChat(grid.state.value, dir) : grid.state.value;
  const uid = starting ?? placed.expanded;
  if (uid === null) return "full";
  grid.state.value = placed;
  // Not awaited: the session arrives once the conversation is on screen, and the box shows what
  // is put there after it came up.
  void requestInCell(grid, uid, request);
  return "ready";
}

export function useOfficeDocuments() {
  const documents = ref<OfficeDocumentRow[]>([]);
  const status = ref<OfficeDocumentsStatus>("loading");

  async function load(): Promise<void> {
    const rows = await readDocuments();
    if (rows) documents.value = rows;
    status.value = rows ? "ready" : "failed";
  }

  /** Show the document beside a conversation about it: the one still open (on screen, or resumed),
   *  else a fresh one, which starts from the note the last one left (officeChatStart.ts). A
   *  conversation is closed by time or by size (common/officeDocuments.ts), decided here, when the
   *  document is opened: nothing is taken from under someone who is reading it.
   *
   *  Once `wanted` says no, the user has gone elsewhere: no conversation is closed, started or brought to the screen. */
  async function open(doc: OfficeDocumentRow, wanted: () => boolean = () => true): Promise<OpenOutcome> {
    const grid = officeGrid();
    const dir = grid?.workspace.value;
    if (!grid || !dir) return "failed";
    const openIn = async (session: string): Promise<boolean> => {
      const opened = await post(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/open`, { sessionId: session });
      if (opened) noteOpenedIn(session, doc.id, await shownAtOf(opened));
      return opened !== null;
    };
    const stopped = stoppedWhen(grid, dir, wanted);
    const about = await conversationsAbout(doc);
    const stop = stopped();
    if (stop) return stop;
    closeClosed(grid, dir, doc, about.closed);
    // A conversation can be about several documents: its pane is still to be shown this one.
    const onScreen = cellsAbout(grid, dir, doc).map((cell) => cell.session);
    const back = about.open !== null && !onScreen.includes(about.open) ? await wentBackTo(grid, dir, about.open, stopped) : null;
    // Asked again, as that waited. A conversation already resumed for the document gets it, wherever the user is by now.
    const stopLate = stopped();
    if (stopLate === "failed" || (stopLate && !back)) return stopLate;
    if (back) return (await openIn(back.session)) ? back.outcome : "failed";
    const shown = showOpenConversation(grid, dir, doc, about.open);
    if (shown) return (await openIn(shown)) ? "shown" : "failed";
    return openInNew(grid, dir, openIn, documents.value, stopped);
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
    const restored = (await post(`${OFFICE_DOCUMENTS_ROUTE}/${encodeURIComponent(doc.id)}/versions/${n}/restore`, {})) !== null;
    if (restored) await load();
    return restored;
  }

  const startNew = (wanted: () => boolean = () => true): Promise<void> => startNewConversation(documents.value, wanted);
  /** Start on an example's request (OfficeGuide.vue). The list is handed over only once it has been
   *  read: while it loads, or after it failed, the empty one here says nothing about which
   *  conversations are about a document, and the request reads the list for itself. */
  const startRequest = (request: string, wanted: () => boolean = () => true): Promise<RequestOutcome> =>
    startOfficeRequest(request, wanted, status.value === "ready" ? documents.value : undefined);

  return { documents, status, load, open, remove, versions, restore, startNew, startRequest };
}
