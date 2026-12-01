// Brings office mode's one cell on screen: the workspace's Claude session, enlarged.
//
// It also hands the grid to the office bar's conversation list (officeChats.ts).
//
// Once per entry into the mode, and only once the workspace directory is known (it arrives with
// `/api/config`). Not a standing rule: after that the grid is the user's again, so collapsing the
// cell or enlarging another one is not fought.
import { watch, type Ref } from "vue";
import { bindOfficeGrid } from "./officeChats";
import { officeMode } from "./officeMode";
import { enterOffice, officeSessionIds, type UidTaken } from "../components/officeCell";
import { OFFICE_SESSIONS_ROUTE } from "../../common/officeDocuments";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { usePubSub } from "./usePubSub";
import { keepNextCellNumberFree } from "./freeCellNumbers";
import type { GridState } from "../components/gridTabs";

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

/** Tell the server which sessions are shown in office mode, each once: it is what makes their agent
 *  work the way an office user expects (server/office/officeSessions.ts). A report that did not
 *  arrive is sent again a few times while the session is still shown: the list of sessions need
 *  not change again, so waiting for that would leave it unreported. */
function reportOfficeSessions(state: Ref<GridState>, workspace: Ref<string | null>): void {
  const reported = new Set<string>();
  const shown = (): string[] => (officeMode.value && workspace.value ? officeSessionIds(state.value.cells, workspace.value) : []);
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

export function useOfficeCell(state: Ref<GridState>, workspace: Ref<string | null>, taken: UidTaken = () => false): void {
  // In every grid, office mode or not: this is the one place the grid hands over what `taken` asks.
  keepNextCellNumberFree(state, taken);
  bindOfficeGrid(state, workspace, taken);
  reportOfficeSessions(state, workspace);
  let entered = false;
  watch(
    [officeMode, workspace],
    ([on, dir]) => {
      if (!on) {
        entered = false;
        return;
      }
      if (entered || !dir) return;
      entered = true;
      state.value = enterOffice(state.value, dir, taken);
    },
    { immediate: true },
  );
}
