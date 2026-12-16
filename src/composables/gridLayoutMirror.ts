// The grid's layout, kept in the browser (`grid_v2`) and copied to the server (#3427). The browser's
// copy is the one the grid runs from; the server's is what a browser that lost its own is offered.
//
// A grid that loads with no sessions HOLDS its writes until the user restores or dismisses the offer:
// its first change would otherwise overwrite the very copy it is offering.
import { ref } from "vue";
import { initialState, LEGACY_KEY, parseGridState, STATE_KEY, type GridState } from "../components/gridTabs";
import { cellKey, layoutToWrite } from "../components/gridLayoutToWrite";
import { cellsToOffer, sessionIdsOf, type OfferedCell } from "../components/gridLayoutOffer";
import { openCellAt } from "./useNewTerminal";
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeMode } from "./officeMode";
import { adoptOfficeGrid, viewOf, withView, type PlaceView } from "../components/officePlace";

// The grid and the office show one set of cells, and each has its own view of them (officePlace.ts).
// What is stored, here and on the server, is the cells with the GRID's view: the office's enlarged
// conversation is not the layout of the terminals, and a tab on the grid's address must not come
// back to it. The conversation the office showed last is kept beside it, in this browser only.
export const OFFICE_SHOWN_KEY = "office_shown_v1";
// Earlier versions kept the office's cells in a grid of their own. Read once, then dropped.
export const OFFICE_STATE_KEY = "grid_office_v1";

// The grid's view while the office is on screen. Null while the grid itself is.
let gridView: PlaceView | null = null;

const stored = (state: GridState): GridState => (officeMode.value && gridView ? { ...state, ...gridView } : state);

// The conversation the office has on screen. By cell number while the page lives, and by session
// in storage: a grid read back from storage numbers its cells again from their position.
let shownUid: number | null = null;

/** The cell holding the conversation the office had on screen when it was last left. */
export function officeShownLast(state: GridState): number | null {
  if (state.cells.some((cell) => cell.uid === shownUid)) return shownUid;
  const session = localStorage.getItem(OFFICE_SHOWN_KEY);
  return state.cells.find((cell) => session !== null && cell.session === session)?.uid ?? null;
}

function keepOfficeShown(state: GridState, uid: number | null): void {
  shownUid = uid;
  const session = state.cells.find((cell) => cell.uid === uid)?.session ?? null;
  if (session === null) localStorage.removeItem(OFFICE_SHOWN_KEY);
  else localStorage.setItem(OFFICE_SHOWN_KEY, session);
}

/** The office is coming on screen over `state`: the grid's view of it is kept to come back to. */
export function holdGridView(state: GridState): void {
  gridView ??= viewOf(state);
}

/** The grid is on screen again: `state` with the view it had before the office took over. With
 *  `asItIs`, the grid was brought up at a cell someone picked, and that is the view it keeps. */
export function releaseGridView(state: GridState, asItIs = false): GridState {
  if (!gridView) return state;
  const view = gridView;
  gridView = null;
  // A copy, so the grid stores it: its last save was made in the office, with the held view.
  return asItIs ? { ...state } : withView(state, view);
}

const ROUTE = "/api/grid-layout";
const MIRROR_DEBOUNCE_MS = 1000;

/** The cells offered back, or null when there is nothing to offer or the user has decided. */
export const offeredCells = ref<OfferedCell[] | null>(null);

let latest: GridState | null = null;
let held = false;
let unsent = false;
let timer: ReturnType<typeof setTimeout> | null = null;

const body = (state: GridState) => JSON.stringify({ layout: state });

async function send(): Promise<void> {
  timer = null;
  if (!latest || !unsent) return;
  unsent = false;
  try {
    const res = await fetchWithTimeout(ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: body(latest) });
    if (!res.ok) throw new Error(`POST ${ROUTE} → ${res.status}`);
  } catch (err) {
    // Still pending, so leaving the page sends it; no timed retry, since the next change sends it too.
    unsent = true;
    console.warn("[grid-layout] could not copy the layout to the server:", err);
  }
}

function schedule(): void {
  unsent = true;
  if (!held && timer === null) timer = setTimeout(() => void send(), MIRROR_DEBOUNCE_MS);
}

// A change made in the last second before the page goes would otherwise never leave it.
function flushOnLeave(): void {
  if (held || !latest || !unsent) return;
  unsent = false;
  navigator.sendBeacon(ROUTE, new Blob([body(latest)], { type: "application/json" }));
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flushOnLeave);

// What this page has met in storage and in its own grid (gridLayoutToWrite.ts). A cell joins
// `seenStored` only once a write holding it has landed: one a full disk refused was never stored, and
// counting it would read its absence next time as another tab having closed it.
const seenStored = new Set<string>();
const seenMine = new Set<string>();
const runningIn = (state: GridState | null) => (state?.cells ?? []).filter((cell) => cell.session !== null);
const meetStored = (state: GridState | null): void => runningIn(state).forEach((cell) => seenStored.add(cellKey(cell)));
const meetMine = (state: GridState): void =>
  runningIn(state).forEach((cell) => {
    if (cell.session !== null) seenMine.add(cell.session);
  });

function layoutInStorage(): GridState | null {
  try {
    return parseGridState(localStorage.getItem(STATE_KEY));
  } catch {
    return null;
  }
}

/** Keep this state: in the browser, and (unless held) on the server. What is written also keeps the
 *  cells another tab opened or closed since this one last met storage (#4091). A browser that cannot
 *  store it — a full disk — still sends it, which is the case the server's copy is for. Answers
 *  whether the browser stored it. */
export function saveGridState(state: GridState): boolean {
  const kept = stored(state);
  const inStorage = layoutInStorage();
  const written = layoutToWrite(kept, inStorage, { storedCells: seenStored, mineSessions: seenMine });
  meetMine(kept);
  meetStored(inStorage);
  latest = written;
  schedule();
  try {
    if (officeMode.value) keepOfficeShown(state, state.expanded);
    localStorage.setItem(STATE_KEY, JSON.stringify(written));
    meetStored(written);
    return true;
  } catch (err) {
    console.warn("[grid-layout] the browser could not store the layout:", err);
    return false;
  }
}

function release(): void {
  held = false;
  offeredCells.value = null;
  if (unsent) schedule();
}

const openSessionIds = (): string[] => (latest ? sessionIdsOf(latest) : []);
const stringsIn = (value: unknown): string[] => (isUnknownArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

async function readCopy(): Promise<Record<string, unknown> | null> {
  const res = await fetchWithTimeout(ROUTE);
  const answer: unknown = res.ok ? await res.json() : null;
  return isRecord(answer) ? answer : null;
}

async function readOffer(): Promise<void> {
  try {
    const answer = await readCopy();
    const cells = answer ? cellsToOffer(answer.layout, openSessionIds(), stringsIn(answer.attached)) : [];
    if (cells.length > 0) offeredCells.value = cells;
    else release();
  } catch (err) {
    console.warn("[grid-layout] could not read the server's copy of the layout:", err);
    release();
  }
}

/** The grid's starting state, from the browser's copy. When that holds no sessions, the server's copy
 *  is asked for, and writes wait until the user has answered the offer. */
export function loadGridState(): GridState {
  const init = initialState(localStorage.getItem(STATE_KEY), localStorage.getItem(LEGACY_KEY));
  gridView = null;
  shownUid = null;
  const state = withOfficeGrid(init.state);
  latest = state;
  seenStored.clear();
  seenMine.clear();
  meetStored(state);
  meetMine(state);
  // Dropped only once the new key holds the sessions, so a reload in between cannot lose them.
  if (init.migrated && saveGridState(state)) localStorage.removeItem(LEGACY_KEY);
  if (sessionIdsOf(state).length === 0) {
    held = true;
    void readOffer();
  }
  if (!officeMode.value) return state;
  // Loaded in the office: what is stored is the grid's view, and the office's own goes over it.
  // Whether that cell is still a conversation is checked once the workspace is known (useOfficeCell).
  holdGridView(state);
  return { ...state, expanded: officeShownLast(state) };
}

/** `state` with the conversations the office used to keep in a grid of its own, the first time.
 *  Those a full grid has no cell for stay where they were, for the next load to try again. */
function withOfficeGrid(state: GridState): GridState {
  const raw = localStorage.getItem(OFFICE_STATE_KEY);
  if (raw === null) return state;
  const office = initialState(raw, null).state;
  const adopted = adoptOfficeGrid(state, office);
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(adopted.state));
    // A later try finds nothing enlarged, and must not forget what the office has shown since.
    if (adopted.shown !== null) keepOfficeShown(adopted.state, adopted.shown);
    if (adopted.left.length === 0) localStorage.removeItem(OFFICE_STATE_KEY);
    else localStorage.setItem(OFFICE_STATE_KEY, JSON.stringify({ ...office, cells: adopted.left, expanded: null, page: 0 }));
  } catch (err) {
    console.warn("[grid-layout] the browser could not store the layout:", err);
    return state;
  }
  return adopted.state;
}

// Asked again at the moment of restoring: the offer can sit on screen while another tab opens one of
// its sessions, and taking it here would push that tab off it. Null when it cannot be asked.
async function attachedNow(): Promise<string[] | null> {
  try {
    const answer = await readCopy();
    return answer ? stringsIn(answer.attached) : null;
  } catch {
    return null;
  }
}

/** Open the offered cells that are still not on screen anywhere, then let the copy follow this grid again. */
export async function restoreOfferedCells(): Promise<void> {
  const offered = offeredCells.value ?? [];
  offeredCells.value = null; // the bar goes at once, so a second press cannot open them twice
  const attached = await attachedNow();
  // Unasked is not "nothing attached": the offer comes back for another try instead.
  if (attached === null) {
    offeredCells.value = offered;
    return;
  }
  const shown = new Set([...openSessionIds(), ...attached]);
  offered.filter((cell) => cell.session !== null && !shown.has(cell.session)).forEach((cell) => openCellAt(cell, null));
  release();
}

export const dismissOfferedCells = release;
