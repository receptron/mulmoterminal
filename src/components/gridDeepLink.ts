// A link that brings a cell this browser already holds to the front: `/terminals?host=<id>&session=<id>`
// (#4123). It shows one the grid has, exactly as paging to it or enlarging it would. The one cell it adds is for a
// session of this machine that the server started and is still marked as waiting for one (useGridDeepLink).
import type { LocationQuery, LocationQueryValue, RouteLocationNormalizedLoaded } from "vue-router";
import { revealCell, zoomedUid, type Cell, type GridState } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

const HOST_KEY = "host";
const SESSION_KEY = "session";

/** `host: null` is this machine. `session: null` is the host's first cell. */
export type GridDeepLink = { valid: true; host: string | null; session: string | null } | { valid: false };

const valueOf = (value: LocationQueryValue | undefined): string | null => (typeof value === "string" && value.length > 0 ? value : null);

/** The link in a `/terminals` query, or null when the query carries neither key. */
export function gridDeepLinkOf(query: LocationQuery): GridDeepLink | null {
  if (!(HOST_KEY in query) && !(SESSION_KEY in query)) return null;
  const host = query[HOST_KEY];
  const session = query[SESSION_KEY];
  // A key given twice names no single cell: it is a link that matches nothing, not one that matches the first.
  if (Array.isArray(host) || Array.isArray(session)) return { valid: false };
  return { valid: true, host: valueOf(host), session: valueOf(session) };
}

const hostOf = (cell: Cell): string | null => (isRemoteHost(cell.remoteHost) ? cell.remoteHost : null);

/** The uid the link names among `ordered` (the on-screen order), or null when no cell matches.
 *  The host is compared even when a session is named, so a link to the wrong host goes nowhere. */
export function deepLinkTarget(link: GridDeepLink, ordered: readonly Cell[]): number | null {
  if (!link.valid) return null;
  const match = ordered.find((cell) => hostOf(cell) === link.host && (link.session === null || cell.session === link.session));
  return match?.uid ?? null;
}

/** `query` without the link's keys, so a reload or Back does not jump again. */
export function queryWithoutDeepLink(query: LocationQuery): LocationQuery {
  return Object.fromEntries(Object.entries(query).filter(([key]) => key !== HOST_KEY && key !== SESSION_KEY));
}

/** A linked cell shown on a page of the tiled grid, kept on screen while a sort's statuses and priorities
 *  arrive after the load. `layout` is the stored grid it was linked in. */
export interface FollowedCell {
  uid: number;
  page: number;
  layout: string;
}

export type FollowStep = { follow: FollowedCell | null; state: GridState };

// The cells as stored and the sort chosen: what a sort's late facts leave alone, and what a launch, a close,
// a hand move or a new sort changes even when the order shown comes out the same.
export const followLayoutOf = (state: GridState): string => `${state.sortMode}|${state.cells.map((cell) => cell.id).join(",")}`;

/** Where following starts: only a sorted, tiled grid moves cells on its own. */
export function startFollowing(uid: number, state: GridState): FollowedCell | null {
  if (state.sortMode === "manual" || zoomedUid(state) !== null) return null;
  return { uid, page: state.page, layout: followLayoutOf(state) };
}

/** One step of following. Stated as what it PERMITS, since the ways to change a grid are not a list anyone
 *  finishes: only the order shown may have changed. Anything else — a page, a zoom, a cell added, closed or
 *  moved, another sort — stops it; so does any input, which the caller watches for. */
export function followLinkedCell(follow: FollowedCell, state: GridState, order: readonly number[]): FollowStep {
  const stopped = zoomedUid(state) !== null || state.page !== follow.page || followLayoutOf(state) !== follow.layout || !order.includes(follow.uid);
  if (stopped) return { follow: null, state };
  const revealed = revealCell(state, follow.uid, order);
  if (revealed.page === state.page) return { follow, state };
  return { follow: { ...follow, page: revealed.page }, state: revealed };
}

export const isGridLink = ({ name, query }: Pick<RouteLocationNormalizedLoaded, "name" | "query">): boolean =>
  name === "terminals" && gridDeepLinkOf(query) !== null;
