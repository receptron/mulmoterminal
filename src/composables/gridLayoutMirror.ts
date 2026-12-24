// The grid's layout, kept in the browser (`grid_v2`) and copied to the server (#3427). The browser's
// copy is the one the grid runs from; the server's is what a browser that lost its own is offered.
//
// A grid that loads with no sessions HOLDS its writes until the user restores or dismisses the offer:
// its first change would otherwise overwrite the very copy it is offering.
import { ref } from "vue";
import { initialState, LEGACY_KEY, parseGridState, STATE_KEY, type Cell, type GridState } from "../components/gridTabs";
import { memoryOf, planWrite, withStoredElsewhere, type SaveMemory } from "../components/gridLayoutToWrite";
import { changeStoredCell } from "../components/storedCellChange";
import { cellsToOffer, sessionIdsOf, type OfferedCell } from "../components/gridLayoutOffer";
import { restoreCell } from "./useNewTerminal";
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeMode } from "./officeMode";
import { adoptOfficeGrid, viewOf, withView, type PlaceView } from "../components/officePlace";
import { openedSince } from "../components/cellOpening";
import { activityKeyOf } from "../components/remoteCell";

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
// in storage: a grid read back from storage numbers its cells again from their position. The
// session is stored with its host, so a remote terminal carrying the same id is not taken for it.
let shownUid: number | null = null;

/** The cell holding the conversation the office had on screen when it was last left. */
export function officeShownLast(state: GridState): number | null {
  if (state.cells.some((cell) => cell.uid === shownUid)) return shownUid;
  const key = localStorage.getItem(OFFICE_SHOWN_KEY);
  return state.cells.find((cell) => key !== null && activityKeyOf(cell) === key)?.uid ?? null;
}

function keepOfficeShown(state: GridState, uid: number | null): void {
  shownUid = uid;
  const shown = state.cells.find((cell) => cell.uid === uid);
  const key = shown ? activityKeyOf(shown) : null;
  if (key === null) localStorage.removeItem(OFFICE_SHOWN_KEY);
  else localStorage.setItem(OFFICE_SHOWN_KEY, key);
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
// The server is sent what the browser holds when sending, since another tab may have stored a newer
// layout since this one saved. A tab whose save the browser refused tries to store its grid again
// first, and sends its own layout only while the browser still refuses: that is the full disk the
// server's copy is for. Another tab sending after it then cannot know of it.
let refusedGrid: GridState | null = null;
// While a save stays refused, what another tab stores is the only sign of what it did meanwhile.
function noteStoredElsewhere(event: StorageEvent): void {
  if (!refusedGrid || event.key !== STATE_KEY || event.storageArea !== localStorage) return;
  memory = withStoredElsewhere(memory, refusedGrid, parseGridState(event.newValue));
}
if (typeof window !== "undefined") window.addEventListener("storage", noteStoredElsewhere);

const toSend = (): GridState | null => {
  if (refusedGrid) storePlanned(refusedGrid);
  return refusedGrid ? latest : (layoutInStorage() ?? latest);
};

async function send(): Promise<void> {
  timer = null;
  // A timer can predate the hold (a legacy grid migrated to an empty one saves before the offer is
  // asked for); the change stays pending, and release sends it.
  if (held || !unsent) return;
  const layout = toSend();
  if (!layout) return;
  unsent = false;
  try {
    const res = await fetchWithTimeout(ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: body(layout) });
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
  if (held || !unsent) return;
  const layout = toSend();
  if (!layout) return;
  unsent = false;
  navigator.sendBeacon(ROUTE, new Blob([body(layout)], { type: "application/json" }));
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flushOnLeave);

// What this page remembers between saves, to tell a cell another tab opened or closed from its own
// (gridLayoutToWrite.ts). Set again by loadGridState.
let memory: SaveMemory = memoryOf({ cells: [], expanded: null, page: 0, nextUid: 0, sortMode: "manual" });

function layoutInStorage(): GridState | null {
  try {
    return parseGridState(localStorage.getItem(STATE_KEY));
  } catch {
    return null;
  }
}

/** Store `grid` planned over what storage holds now, remembering what that tells the next save.
 *  `beforeStore` runs inside the same attempt. Answers whether the browser stored it. */
function storePlanned(grid: GridState, beforeStore: () => void = () => {}): boolean {
  const plan = planWrite(grid, layoutInStorage(), memory);
  latest = plan.layout;
  try {
    beforeStore();
    localStorage.setItem(STATE_KEY, JSON.stringify(plan.layout));
    memory = plan.memoryIfStored;
    refusedGrid = null;
    return true;
  } catch (err) {
    memory = plan.memoryIfRefused;
    refusedGrid = grid;
    console.warn("[grid-layout] the browser could not store the layout:", err);
    return false;
  }
}

/** Keep this state: in the browser, and (unless held) on the server. What is written also keeps the
 *  cells another tab opened or closed since this one last met storage (#4091). A browser that cannot
 *  store it — a full disk — still sends it, which is the case the server's copy is for. Answers
 *  whether the browser stored it. */
export function saveGridState(state: GridState): boolean {
  const kept = storePlanned(stored(state), () => {
    if (officeMode.value) keepOfficeShown(state, state.expanded);
  });
  schedule();
  return kept;
}

/** Keep one change of one cell, `after` being this grid with it made, and leave the rest of the stored layout as it is.
 *  Answers false when only a save of the whole grid will do: nothing is stored, or the browser does not store. */
export function saveCellChange(cell: Cell, now: Cell | null, after: GridState): boolean {
  if (refusedGrid) return false;
  // The office's enlarged cell is not the stored layout's (`stored`).
  const zoomed = officeMode.value ? null : (after.cells.find((other) => other.uid === after.expanded) ?? null);
  try {
    const change = changeStoredCell(localStorage.getItem(STATE_KEY), memory, { cell, now, zoomed, others: after.cells.filter(({ uid }) => uid !== cell.uid) });
    if (!change) return false;
    // Another tab's office may have shown a conversation since, which this cell's going says nothing of.
    // One shown before it had a session left nothing stored, which is then what this tab stored.
    const wasShown = localStorage.getItem(OFFICE_SHOWN_KEY) === activityKeyOf(cell) && (activityKeyOf(cell) !== null || after.expanded === cell.uid);
    if (officeMode.value && wasShown) keepOfficeShown(after, after.expanded);
    localStorage.setItem(STATE_KEY, change.text);
    memory = change.memory;
    // What is sent if the browser's copy cannot be read by then.
    latest = parseGridState(change.text);
  } catch {
    return false;
  }
  schedule();
  return true;
}

function release(): void {
  held = false;
  offeredCells.value = null;
  if (unsent) schedule();
}

const openKeys = (): string[] => [...memory.mineBefore];
const stringsIn = (value: unknown): string[] => (isUnknownArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

async function readCopy(): Promise<Record<string, unknown> | null> {
  const res = await fetchWithTimeout(ROUTE);
  const answer: unknown = res.ok ? await res.json() : null;
  return isRecord(answer) ? answer : null;
}

async function readOffer(): Promise<void> {
  try {
    const answer = await readCopy();
    const cells = answer ? cellsToOffer(answer.layout, openKeys(), stringsIn(answer.attached)) : [];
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
  refusedGrid = null;
  memory = memoryOf(state);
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
// its sessions (taking it here would push that tab off it) or closes one (restoring it would bring
// back what was closed). The cells still offered now, by session; null when the copy cannot be asked.
async function offeredNow(): Promise<Map<string, OfferedCell> | null> {
  try {
    const answer = await readCopy();
    // A copy the server could not read comes back as no layout; it is not a copy now empty.
    if (!answer || parseGridState(JSON.stringify(answer.layout ?? null)) === null) return null;
    const offered = cellsToOffer(answer.layout, openKeys(), stringsIn(answer.attached));
    return openedSince(offered, new Map());
  } catch {
    return null;
  }
}

/** Open the offered cells that are still not on screen anywhere, then let the copy follow this grid again. */
export async function restoreOfferedCells(): Promise<void> {
  const offered = offeredCells.value ?? [];
  offeredCells.value = null; // the bar goes at once, so a second press cannot open them twice
  const still = await offeredNow();
  // Unasked is not "nothing left": the offer comes back for another try instead.
  if (still === null) {
    offeredCells.value = offered;
    return;
  }
  const sessions = new Set(offered.map((cell) => activityKeyOf(cell) ?? ""));
  [...sessions].flatMap((session) => still.get(session) ?? []).forEach(restoreCell);
  release();
}

export const dismissOfferedCells = release;
