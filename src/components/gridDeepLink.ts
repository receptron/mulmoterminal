// A link that brings a cell this browser already holds to the front: `/terminals?host=<id>&session=<id>`
// (#4123). It adds no cell: it shows one the grid has, exactly as paging to it or enlarging it would.
import type { LocationQuery, LocationQueryValue } from "vue-router";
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

/** A linked cell shown on a page of the tiled grid, kept on screen while the order settles. */
export interface FollowedCell {
  uid: number;
  page: number;
}

export type FollowStep = { follow: FollowedCell | null; state: GridState };

/** One step of following a linked cell through reorders (a sort's statuses and priorities arrive after the
 *  load). It stops once the user has acted — paged or enlarged — or the cell is gone; otherwise a reorder
 *  that carried the cell off its page brings that page back. */
export function followLinkedCell(follow: FollowedCell, state: GridState, order: readonly number[]): FollowStep {
  const stopped = zoomedUid(state) !== null || state.page !== follow.page || !order.includes(follow.uid);
  if (stopped) return { follow: null, state };
  const revealed = revealCell(state, follow.uid, order);
  if (revealed.page === state.page) return { follow, state };
  return { follow: { uid: follow.uid, page: revealed.page }, state: revealed };
}
