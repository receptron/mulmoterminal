import { closeCell, insertCellAfter, isOccupied, MAX_TERMINALS, runningCount, type Cell, type GridState, type NewCell } from "./gridTabs";
import { cellForAgent, cellForPanelResume } from "./launchCell";

/** The cell office mode shows: a Claude session in the workspace directory, on this machine.
 *
 *  Claude because the chat is offered for Claude only (chatStop.ts), and the workspace because that
 *  is where a session reaches every Canvas tool without registering anything. A cell already there
 *  is reused, so the conversation the user left is the one they come back to. The first one in grid
 *  order wins, so the choice does not move between reloads. */
const isOfficeCell = (cell: Cell, workspace: string): boolean =>
  isOccupied(cell) && cell.cwd === workspace && cell.agent === undefined && !cell.command && !cell.launcher && !cell.remoteHost && !cell.customAgent;

/** The sessions office mode is showing: every conversation in the workspace that has one yet. */
export function officeSessionIds(cells: readonly Cell[], workspace: string): string[] {
  return cells.filter((cell) => isOfficeCell(cell, workspace)).flatMap((cell) => (cell.session ? [cell.session] : []));
}

export function officeCellUid(cells: readonly Cell[], workspace: string): number | null {
  return cells.find((cell) => isOfficeCell(cell, workspace))?.uid ?? null;
}

/** Whether a terminal connection is still filed under this cell number. */
export type UidTaken = (uid: number) => boolean;
const NONE_TAKEN: UidTaken = () => false;

/** The grid with its next cell number moved past any a terminal connection still holds.
 *
 *  A connection is filed under its cell's number and outlives the cell's component, and a cell that
 *  names no session takes over whatever connection has its number (useTerminalConnections `attach`).
 *  So a new chat given a number an earlier connection kept showed that earlier conversation, and
 *  started it again when it had stopped. The grid's numbers and the connections' part ways when the
 *  grid is read back from storage while the page stays loaded: a hot reload in development, with
 *  the stored grid written by another tab in between. */
export function pastTakenUids(state: GridState, taken: UidTaken): GridState {
  let next = state.nextUid;
  while (taken(next)) next += 1;
  return next === state.nextUid ? state : { ...state, nextUid: next };
}

/** No cell to insert after: the new one goes at the end. */
const AT_THE_END = -1;

/** `cell` added to the grid and enlarged, or null when the grid is full.
 *
 *  Placed without paging to it, which `placeCell` in GridView exists to do: enlarged, every cell is
 *  mounted whatever page it is on, and mounting is what starts one. The empty launch tile a fresh
 *  grid keeps is dropped, as a launch from the panel drops it. */
function placeEnlarged(current: GridState, cell: NewCell, taken: UidTaken): GridState | null {
  if (runningCount(current.cells) >= MAX_TERMINALS) return null;
  const state = pastTakenUids(current, taken);
  const uid = state.nextUid;
  const empty = state.cells.find((existing) => !isOccupied(existing));
  const placed = insertCellAfter(state, AT_THE_END, cell);
  if (!placed.cells.some((existing) => existing.uid === uid)) return null;
  return { ...(empty ? closeCell(placed, empty.uid) : placed), expanded: uid };
}

/** The grid as the office shows it: a conversation of the workspace enlarged. The one the office
 *  showed last (`last`) when it is still there, else the first in grid order, else a new one.
 *
 *  A full grid with no conversation in it enlarges nothing: no chat can be started, and whatever
 *  the grid had enlarged is a terminal, not the chat that was promised. */
export function enterOffice(state: GridState, workspace: string, taken: UidTaken = NONE_TAKEN, last: number | null = null): GridState {
  const remembered = state.cells.find((cell) => cell.uid === last && isOfficeCell(cell, workspace))?.uid ?? null;
  const existing = remembered ?? officeCellUid(state.cells, workspace);
  if (existing !== null) return state.expanded === existing ? state : { ...state, expanded: existing };
  return placeEnlarged(state, cellForAgent(workspace, "claude"), taken) ?? (state.expanded === null ? state : { ...state, expanded: null });
}

/** The conversation the office has on screen, or null when what is enlarged is not one. */
export function officeShownUid(state: Pick<GridState, "cells" | "expanded">, workspace: string): number | null {
  return state.cells.find((cell) => cell.uid === state.expanded && isOfficeCell(cell, workspace))?.uid ?? null;
}

/** A new conversation: another Claude session in the workspace, enlarged. The one that was on screen
 *  keeps running as a cell of its own, so a turn it was in the middle of is not cut. Unchanged when
 *  the grid is full. */
export const newOfficeChat = (state: GridState, workspace: string, taken: UidTaken = NONE_TAKEN): GridState =>
  placeEnlarged(state, cellForAgent(workspace, "claude"), taken) ?? state;

/** A past conversation of the workspace, as office mode's list shows it. */
export interface OfficeChat {
  /** What a cell resumes it by: the running key while it still runs, else the conversation's id. */
  id: string;
  /** Empty for one nothing has been said in yet: the host lists a conversation once it is written. */
  title: string;
  /** When it was last written, or null for one not written yet. */
  mtime: number | null;
  account: string | null;
  /** `current` is the one on screen, `open` has a cell in this grid, `busy` is held by another
   *  window (resuming it here would take it away), `free` can be resumed. */
  state: "current" | "open" | "busy" | "free";
  /** The cell that holds it, for `current` and `open`. */
  uid: number | null;
}

/** One row of the list the host answers with: only what this reads. */
export interface OfficeChatSource {
  id: string;
  title: string;
  mtime: number;
  account?: string;
  attached?: boolean;
  runningKey?: string | null;
}

function chatOf(row: OfficeChatSource, grid: Pick<GridState, "cells" | "expanded">): OfficeChat {
  const holder = grid.cells.find((cell) => cell.session !== null && (cell.session === row.id || cell.session === row.runningKey));
  const base = { id: row.runningKey ?? row.id, title: row.title, mtime: row.mtime, account: row.account ?? null };
  if (holder) return { ...base, state: holder.uid === grid.expanded ? "current" : "open", uid: holder.uid };
  return { ...base, state: row.attached === true ? "busy" : "free", uid: null };
}

/** A cell of the workspace no listed conversation belongs to: a new chat nothing was said in. It
 *  is in the list so that leaving it for another conversation is not the last anyone sees of it. */
function unwritten(cell: Cell, expanded: number | null): OfficeChat {
  return { id: cell.session ?? "", title: "", mtime: null, account: cell.account ?? null, state: cell.uid === expanded ? "current" : "open", uid: cell.uid };
}

/** The list: the chats not written yet, then the rest newest first, each marked with what choosing
 *  it would do. */
export function officeChats(rows: readonly OfficeChatSource[], grid: Pick<GridState, "cells" | "expanded">, workspace: string): OfficeChat[] {
  const listed = [...rows].sort((a, b) => b.mtime - a.mtime).map((row) => chatOf(row, grid));
  const held = new Set(listed.map((chat) => chat.uid));
  const fresh = grid.cells.filter((cell) => isOfficeCell(cell, workspace) && !held.has(cell.uid)).map((cell) => unwritten(cell, grid.expanded));
  return [...fresh, ...listed];
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_HOURS = 24;

/** How long ago, in the UI language: "5 min. ago", "5 分前". */
export function agoIn(locale: string, ms: number, now: number): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const minutes = Math.max(0, Math.floor((now - ms) / MINUTE_MS));
  if (minutes < 1) return format.format(0, "second");
  if (minutes < HOUR_MINUTES) return format.format(-minutes, "minute");
  const hours = Math.floor(minutes / HOUR_MINUTES);
  return hours < DAY_HOURS ? format.format(-hours, "hour") : format.format(-Math.floor(hours / DAY_HOURS), "day");
}

/** The grid with `chat` on screen: its cell enlarged when it has one, else resumed in a new cell.
 *  Unchanged for one held elsewhere, and when a new cell is needed and the grid is full. */
export function openOfficeChat(state: GridState, chat: OfficeChat, workspace: string, taken: UidTaken = NONE_TAKEN): GridState {
  if (chat.uid !== null) return state.expanded === chat.uid ? state : { ...state, expanded: chat.uid };
  if (chat.state !== "free") return state;
  return placeEnlarged(state, cellForPanelResume({ id: chat.id, cwd: workspace, agent: "claude", account: chat.account }), taken) ?? state;
}

/** Whether another conversation can be started or resumed in a cell of its own. */
export const officeHasRoom = (state: GridState): boolean => runningCount(state.cells) < MAX_TERMINALS;
