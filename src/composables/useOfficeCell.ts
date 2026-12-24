// Brings the office's conversation on screen when the office is entered, and gives the grid its
// own view back when it is left (officePlace.ts).
//
// It also hands the grid to the office bar's conversation list (officeChats.ts).
//
// Once per entry, and only once the workspace directory is known (it arrives with
// `/api/config`). Not a standing rule: after that the grid is the user's again, so collapsing the
// cell or enlarging another one is not fought. Asked again only when the cell on screen is closed:
// the grid would enlarge the one beside it, which can be any terminal.
//
// A conversation the grid already holds is enlarged as soon as the office is entered. A NEW one is
// started only when the chat is the place on screen: the office is entered at its documents, and a
// session nobody asked for must not be started behind them.
import { ref, watch, type Ref } from "vue";
import { bindOfficeGrid } from "./officeChats";
import { officeMode, takeGridChoice } from "./officeMode";
import { enterOffice, officeCellUid, officeShownUid } from "../components/officeCell";
import { holdGridView, officeShownLast, releaseGridView } from "./gridLayoutMirror";
import { OFFICE_SESSIONS_ROUTE } from "../../common/officeDocuments";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { usePubSub } from "./usePubSub";
import { closeCell, type GridState } from "../components/gridTabs";
import { keyboardOutsideTile, noteEnlargedByClose } from "./sortEntrantFocus";

const REPORT_RETRY_MS = 5000;
const REPORT_TRIES = 3;

async function postOfficeSession(sessionId: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(OFFICE_SESSIONS_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The session of the conversation the office has on screen, if it has one yet. */
function shownSession(state: GridState, workspace: string): string[] {
  const uid = officeShownUid(state, workspace);
  const session = state.cells.find((cell) => cell.uid === uid)?.session;
  return session ? [session] : [];
}

/** Tell the server which sessions have been shown in the office, each once: it is what makes their agent
 *  work the way an office user expects (server/office/officeSessions.ts). A report that did not
 *  arrive is sent again a few times while the session is still shown: the list of sessions need
 *  not change again, so waiting for that would leave it unreported. */
function reportOfficeSessions(state: Ref<GridState>, workspace: Ref<string | null>, entered: Ref<boolean>, onChat: () => boolean): void {
  const reported = new Set<string>();
  // Only what the office has had on screen: the grid's other conversations in the workspace are
  // terminals someone is working in, and are not told to work as an office user expects. So not
  // before `entered`: until then the enlarged cell is still the one the grid had enlarged. And not
  // away from the chat: a conversation enlarged behind the documents has not been seen yet.
  const shown = (): string[] => (officeMode.value && entered.value && onChat() && workspace.value ? shownSession(state.value, workspace.value) : []);
  async function report(sessionId: string, tries: number): Promise<void> {
    reported.add(sessionId);
    if (await postOfficeSession(sessionId)) return;
    reported.delete(sessionId);
    if (tries >= REPORT_TRIES) return;
    setTimeout(() => {
      if (!reported.has(sessionId) && shown().includes(sessionId)) void report(sessionId, tries + 1);
    }, REPORT_RETRY_MS);
  }
  const reportShown = (): void => {
    for (const id of shown()) if (!reported.has(id)) void report(id, 1);
  };
  watch(() => shown().join(","), reportShown, { immediate: true });
  // The server keeps what it was told in memory. A socket that came back may be a server that
  // started again and knows none of it, so everything shown is reported again.
  let offReconnect: (() => void) | null = null;
  watch(
    officeMode,
    (on) => {
      offReconnect?.();
      offReconnect = on
        ? usePubSub().onReconnect(() => {
            reported.clear();
            reportShown();
          })
        : null;
    },
    { immediate: true },
  );
}

/** `onChat` answers whether the office's chat is the place on screen. Absent, it always is.
 *
 *  Answers what closes a cell of the grid, `order` being the cells on screen. The office's enlarged one is followed by a
 *  conversation, chosen as on entry, and `keepKeyboard` is called when the user was typing somewhere else.
 *  `startedUnasked` is told of each conversation the office starts by itself. */
export function useOfficeCell(
  state: Ref<GridState>,
  workspace: Ref<string | null>,
  close: (uid: number) => void,
  onChat: () => boolean = () => true,
  startedUnasked: (uid: number) => void = () => {},
): (uid: number, order: number[], keepKeyboard: () => void) => void {
  bindOfficeGrid(state, workspace, close);
  // Whether the office has put its own conversation on screen since it was last entered.
  const entered = ref(false);
  // The office was entered with no conversation to show, and away from its chat: none is started
  // until the chat is the place on screen.
  let waiting = false;
  reportOfficeSessions(state, workspace, entered, onChat);
  const choose = (grid: GridState, dir: string, chat: boolean): GridState => {
    // With nothing to show and no chat on screen, the question is asked again when there is one.
    waiting = !chat && officeCellUid(grid.cells, dir) === null;
    entered.value = !waiting;
    const chosen = enterOffice(grid, dir, officeShownLast(grid), chat);
    if (chosen.expanded !== null && !grid.cells.some(({ uid }) => uid === chosen.expanded)) startedUnasked(chosen.expanded);
    return chosen;
  };
  watch(
    [officeMode, workspace, onChat],
    ([on, dir, chat]) => {
      if (!on) {
        entered.value = false;
        waiting = false;
        state.value = releaseGridView(state.value, takeGridChoice());
        return;
      }
      // Before anything is enlarged for the office, and whether or not the workspace is known yet.
      holdGridView(state.value);
      if (entered.value || !dir) return;
      // Chosen in the office while it had no conversation of its own on screen (a document opened,
      // a chat picked from the list): that one stays, and is not traded for the one shown last.
      // Whatever is enlarged was chosen, since waiting began with nothing enlarged — a conversation
      // the list offers that the office would not have picked by itself (a custom agent's) too.
      if (waiting && state.value.expanded !== null) {
        entered.value = true;
        return;
      }
      state.value = choose(state.value, dir, chat);
    },
    { immediate: true },
  );
  let broughtUp: number | null = null;
  watch(
    () => state.value.expanded,
    (uid) => {
      if (uid !== broughtUp) noteEnlargedByClose(null);
    },
  );
  return (uid, order, keepKeyboard) => {
    const closed = closeCell(state.value, uid, order);
    const dir = workspace.value;
    if (!officeMode.value || !(entered.value || waiting) || !dir || state.value.expanded !== uid) {
      state.value = closed;
      return;
    }
    const typingElsewhere = keyboardOutsideTile(uid);
    state.value = choose(closed, dir, onChat());
    broughtUp = state.value.expanded;
    noteEnlargedByClose(broughtUp);
    if (typingElsewhere) keepKeyboard();
  };
}
