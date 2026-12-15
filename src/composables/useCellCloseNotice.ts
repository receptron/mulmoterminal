import { onBeforeUnmount } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsLeftByClose } from "../components/cellsLeftByClose";
import { cellSlotKey } from "../components/cellSlotKey";
import type { Cell } from "../components/gridTabs";
import { release, takeAttachFocusHold } from "./useTerminalConnections";

// Page-lifetime and unbounded on purpose: forgetting one would let a late duplicate of a close act
// again, or a placement older than the close insert it. A page load sees few closes.
let closeSeq = 0;
const lastCloseSeq = new Map<string, number>();
const actedOn = new Set<string>();
// A requested close's frame, by decision, with where the history stood when it tore its cell down.
const tornDownByFrame = new Map<string, number>();
// Where the history stood when the placement that put each session's cell here began; absent for a
// cell the user opened themselves.
const placedSince = new Map<string, number>();

/** Where this page's close history stands; a placement takes it when its request begins. */
export const closeSeqNow = (): number => closeSeq;

/** A close of `sessionId` was decided after a placement that began at `since`, so its answer is stale. */
export const closedSince = (sessionId: string, since: number): boolean => (lastCloseSeq.get(sessionId) ?? 0) > since;

/** An automatic placement put `sessionId` in the grid; `since` is when its request began. */
export function notePlaced(sessionId: string, since: number): void {
  placedSince.set(sessionId, since);
}

/** The first authoritative sighting of a decision acts; any later one, frame or push, is a duplicate. */
function firstSighting(sessionId: string, closeId: string): boolean {
  if (actedOn.has(closeId)) return false;
  actedOn.add(closeId);
  lastCloseSeq.set(sessionId, ++closeSeq);
  return true;
}

/** A local cell closed itself on its exit frame. An agent's own end is a confirmed end, so it is the
 *  decision's sighting. A requested close's frame can follow a failed kill, so it only records that
 *  this cell is gone: the push, sent once the end is confirmed, still speaks for the page. */
export function noteFrameClose(sessionId: string, closeId: string, closedOnRequest: boolean): void {
  placedSince.delete(sessionId);
  if (closedOnRequest) tornDownByFrame.set(closeId, ++closeSeq);
  else firstSighting(sessionId, closeId);
}

/** After a requested close's frame took its cell, a cell showing the id now is the user's reopen, or
 *  an automatic placement: stale if its request began before that frame, the user's if after. */
function survivesPush(sessionId: string, frameSeq: number | undefined): boolean {
  if (frameSeq === undefined) return false;
  const since = placedSince.get(sessionId);
  return since === undefined || since >= frameSeq;
}

/** Drop the cells the server's cell-close notice names (#4073). The slot is released, not
 *  terminated: the session is already over, and a terminate sent now could reap whatever resumed
 *  the id since. */
export function useCellCloseNotice(cells: () => readonly Cell[], drop: (cell: Cell) => void): void {
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data) || !firstSighting(data.sessionId, data.closeId)) return;
    if (survivesPush(data.sessionId, tornDownByFrame.get(data.closeId))) return;
    placedSince.delete(data.sessionId);
    cellsLeftByClose(cells(), data.sessionId).forEach((cell) => {
      release(cellSlotKey(cell.id));
      // A cell closed before it ever mounted never reached the attach that consumes its focus hold.
      takeAttachFocusHold(cellSlotKey(cell.id));
      drop(cell);
    });
  });
  onBeforeUnmount(unsubscribe);
}
