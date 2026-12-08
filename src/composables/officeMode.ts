// Office: a MODE of the whole app, not a place in it (plans/feat-office-toolbar-switch.md).
//
// It is a way of SHOWING the app, not a second one: the same cells, the same sessions, the same
// Canvas pane. What changes is that one workspace conversation is enlarged and shown as a chat,
// and the chrome that supervises many sessions (roster, cell header) is left out.
//
// The mode has places of its own, peers of each other: the documents (`/office/documents`) and
// the collections, and the conversation (`/office`, what `mulmoterminal --office` opens), which is
// reached by starting or choosing one. The
// address says which mode is on: an office address is the office, `/terminals` is not, and a
// full-screen view opened over either keeps the mode it was opened in, so Collections opened from
// the office is the office's Collections.
import { ref } from "vue";

/** The address of the office. Read here as well as by the router: the grid loads its stored layout
 *  before the first navigation resolves. */
export const OFFICE_PATH = "/office";
export const OFFICE_ROUTE = "office";
/** The documents, a place of the office beside its chat. */
export const OFFICE_DOCUMENTS_PATH = "/office/documents";
export const OFFICE_DOCUMENTS_PLACE = "officeDocuments";
const GRID_ROUTE = "terminals";
const OFFICE_PATHS: ReadonlySet<string> = new Set([OFFICE_PATH, OFFICE_DOCUMENTS_PATH]);
const OFFICE_ROUTES: ReadonlySet<unknown> = new Set([OFFICE_ROUTE, OFFICE_DOCUMENTS_PLACE]);
// A trailing slash is the same address.
const isOfficePath = (path: string): boolean => OFFICE_PATHS.has(path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path);

// Written by earlier versions, where the mode belonged to the tab rather than to the address.
const LEGACY_KEY = "mt-office-mode";

/** Whether `origin`, the place a full-screen view was opened over (overlayOrigin.ts), is the
 *  office. It is a full path, so a query or a hash on it does not make it another place. */
const isOfficeOrigin = (origin: unknown): boolean => typeof origin === "string" && isOfficePath(origin.split(/[?#]/)[0] ?? "");

function atStart(): boolean {
  try {
    sessionStorage.removeItem(LEGACY_KEY);
    if (isOfficePath(window.location.pathname)) return true;
    // A full-screen view loaded again keeps the place it was opened over.
    const state: unknown = window.history.state;
    return typeof state === "object" && state !== null && "returnPath" in state && isOfficeOrigin(state.returnPath);
  } catch {
    return false;
  }
}

/** Whether the app is in office mode: one of the office's places is on screen, or is the one
 *  under a full-screen view. */
export const officeMode = ref(atStart());

// Set when the grid is brought on screen AT something while the office is the place.
let chosen = false;

/** The grid is being shown at a cell someone picked: a terminal from the palette, a session's
 *  link, a terminal just opened. It comes up there, not with the view the office was entered
 *  over. Called before the navigation, which is what leaves the office. */
export function gridShownAtChoice(): void {
  if (officeMode.value) chosen = true;
}

/** Whether the grid is coming up at a chosen cell. Asked once, as the office is left. */
export function takeGridChoice(): boolean {
  const was = chosen;
  chosen = false;
  return was;
}

/** The route changed. The office's places and the grid decide for themselves. Any other route is a view drawn over
 *  one of them: `origin` is the place its history entry was opened over, and that is the place
 *  under it, so going back to an entry and closing it lands where it shows. An entry that records
 *  none keeps the place that was there. */
export function followRoute(name: unknown, origin?: unknown): void {
  if (OFFICE_ROUTES.has(name)) {
    officeMode.value = true;
    chosen = false;
  } else if (name === GRID_ROUTE) officeMode.value = false;
  else if (typeof origin === "string") officeMode.value = isOfficeOrigin(origin);
}

/** Whether the grid is the screen in front: as terminals, or as the office's chat. The office's
 *  documents are drawn over it, as a full-screen view is. */
export const isGridScreen = (name: unknown): boolean => name === GRID_ROUTE || name === OFFICE_ROUTE;
