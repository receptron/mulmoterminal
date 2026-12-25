// The session a link into the grid names, when the server started it (#4123): it is given its cell, or shown anew in the one it has.
import type { Ref } from "vue";
import { AT_THE_END } from "../components/chatPlacement";
import type { GridState } from "../components/gridTabs";
import { localCellOf } from "../components/localSessionCell";
import { placeUnplacedRow, unplacedRows } from "../components/placeUnplacedRow";
import { reconnectsOf } from "./useTerminalConnections";

/** `runsAgain` shows the new agent of a session in the cell it has. */
export function useLinkedSession(state: Ref<GridState>, fallbackCwd: () => string | null, runsAgain: (session: string) => void) {
  let closes: Set<string> | null = null;
  /** Gives a session the link names its cell, and no other session one. Nothing at all once it is not `wanted`: a cell
   *  added late moves a sorted page under the user. The session keeps its mark, for the next visit or push. */
  const place = async (session: string | null, wanted: () => boolean): Promise<void> => {
    if (session === null) return;
    const closedMeanwhile = (closes = new Set());
    const row = (await unplacedRows().catch(() => [])).find(({ id }) => id === session);
    if (closes === closedMeanwhile) closes = null;
    if (!row || closedMeanwhile.has(session)) return;
    if (localCellOf(state.value.cells, session)) return runsAgain(session);
    if (wanted()) state.value = placeUnplacedRow(state.value, AT_THE_END, { ...row, reveal: true }, fallbackCwd());
  };
  /** For a cell that saw its agent end: it says so until it is told of the new one. */
  const lookAgain = (session: string | null): void => {
    if (session !== null && reconnectsOf(session).length > 0) void place(session, () => false);
  };
  return { place, lookAgain, closed: (session: string) => closes?.add(session) };
}
