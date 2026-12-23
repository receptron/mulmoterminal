import { closeCell, insertCellAfter, isOccupied, MAX_TERMINALS, openedByUser, runningCount, type Cell, type GridState, type NewCell } from "./gridTabs";
import { cellForAgent, cellForPanelResume } from "./launchCell";
import { activityKeyOf } from "./remoteCell";

/** The cell office mode shows: a Claude session in the workspace directory, on this machine.
 *
 *  Claude because the chat is offered for Claude only (chatStop.ts), and the workspace because that
 *  is where a session reaches every Canvas tool without registering anything. A cell already there
 *  is reused, so the conversation the user left is the one they come back to. The first one in grid
 *  order wins, so the choice does not move between reloads. */
const isOfficeCell = (cell: Cell, workspace: string): boolean =>
  isOccupied(cell) && cell.cwd === workspace && cell.agent === undefined && !cell.command && !cell.launcher && !cell.remoteHost && !cell.customAgent;

/** The office conversations on the grid that have a session yet, in grid order. Decide from these cells,
 *  not by matching their session ids: a remote cell can carry the same id as a local one. */
export function officeCells(cells: readonly Cell[], workspace: string): (Cell & { session: string })[] {
  return cells.flatMap((cell) => (cell.session && isOfficeCell(cell, workspace) ? [{ ...cell, session: cell.session }] : []));
}

/** The sessions office mode is showing: every conversation in the workspace that has one yet. */
export function officeSessionIds(cells: readonly Cell[], workspace: string): string[] {
  return officeCells(cells, workspace).map((cell) => cell.session);
}

export function officeCellUid(cells: readonly Cell[], workspace: string): number | null {
  return cells.find((cell) => isOfficeCell(cell, workspace))?.uid ?? null;
}

/** No cell to insert after: the new one goes at the end. */
const AT_THE_END = -1;

/** `cell` added to the grid and enlarged, or null when the grid is full.
 *
 *  Placed without paging to it, which `placeCell` in GridView exists to do: enlarged, every cell is
 *  mounted whatever page it is on, and mounting is what starts one. The empty launch tile a fresh
 *  grid keeps is dropped, as a launch from the panel drops it. */
function placeEnlarged(state: GridState, cell: NewCell): GridState | null {
  if (runningCount(state.cells) >= MAX_TERMINALS) return null;
  const uid = state.nextUid;
  const empty = state.cells.find((existing) => !isOccupied(existing));
  const placed = insertCellAfter(state, AT_THE_END, openedByUser(cell));
  if (!placed.cells.some((existing) => existing.uid === uid)) return null;
  return { ...(empty ? closeCell(placed, empty.uid) : placed), expanded: uid };
}

/** The grid as the office shows it: a conversation of the workspace enlarged. The one the office
 *  showed last (`last`) when it is still there, else the first in grid order, else a new one.
 *
 *  A new one only with `mayStart`: the office is entered at its documents, and a conversation
 *  nobody asked for is not started behind them. It waits for the chat to be the place on screen.
 *
 *  A grid with no conversation in it that starts none enlarges nothing: whatever the grid had
 *  enlarged is a terminal, not the chat that was promised. That is a full grid too. */
export function enterOffice(state: GridState, workspace: string, last: number | null = null, mayStart = true): GridState {
  const remembered = state.cells.find((cell) => cell.uid === last && isOfficeCell(cell, workspace))?.uid ?? null;
  const existing = remembered ?? officeCellUid(state.cells, workspace);
  if (existing !== null) return state.expanded === existing ? state : { ...state, expanded: existing };
  const started = mayStart ? placeEnlarged(state, cellForAgent(workspace, "claude")) : null;
  return started ?? (state.expanded === null ? state : { ...state, expanded: null });
}

/** The conversation the office has on screen, or null when what is enlarged is not one. */
export function officeShownUid(state: Pick<GridState, "cells" | "expanded">, workspace: string): number | null {
  return state.cells.find((cell) => cell.uid === state.expanded && isOfficeCell(cell, workspace))?.uid ?? null;
}

/** A new conversation: another Claude session in the workspace, enlarged. The one that was on screen
 *  keeps running as a cell of its own, so a turn it was in the middle of is not cut. Unchanged when
 *  the grid is full. */
export const newOfficeChat = (state: GridState, workspace: string): GridState => placeEnlarged(state, cellForAgent(workspace, "claude")) ?? state;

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

/** The cell that has the conversation `id`, which can run under another id. One of this machine's: a remote cell carrying the
 *  same id is another conversation. */
export function chatHolder(cells: readonly Cell[], id: string, runningKey: string | null = null): Cell | undefined {
  return cells.find((cell) => {
    const key = activityKeyOf(cell);
    return key !== null && (key === id || key === runningKey);
  });
}

function chatOf(row: OfficeChatSource, grid: Pick<GridState, "cells" | "expanded">): OfficeChat {
  const holder = chatHolder(grid.cells, row.id, row.runningKey);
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

const enlarged = (state: GridState, uid: number): GridState => (state.expanded === uid ? state : { ...state, expanded: uid });

/** The grid with `chat` on screen: its cell enlarged when it has one, else resumed in a new cell. The grid is looked at again
 *  before one is added: two cells of one session take it from each other. Unchanged for one held elsewhere, and when a new cell
 *  is needed and the grid is full. */
export function openOfficeChat(state: GridState, chat: OfficeChat, workspace: string): GridState {
  if (chat.uid !== null) return enlarged(state, chat.uid);
  if (chat.state !== "free") return state;
  const holder = chatHolder(state.cells, chat.id);
  if (holder) return enlarged(state, holder.uid);
  return placeEnlarged(state, cellForPanelResume({ id: chat.id, cwd: workspace, agent: "claude", account: chat.account })) ?? state;
}

/** Whether another conversation can be started or resumed in a cell of its own. */
export const officeHasRoom = (state: GridState): boolean => runningCount(state.cells) < MAX_TERMINALS;
