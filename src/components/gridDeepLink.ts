// A link that brings a cell this browser already holds to the front: `/terminals?host=<id>&session=<id>`
// (#4123). Read-only by design: it names a cell, it never starts one, so it is safe to put in a dashboard.
import type { LocationQuery, LocationQueryValue } from "vue-router";
import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

const HOST_KEY = "host";
const SESSION_KEY = "session";

/** `host: null` is this machine. `session: null` is the host's first cell. */
export type GridDeepLink = { valid: true; host: string | null; session: string | null } | { valid: false };

type QueryValue = LocationQueryValue | LocationQueryValue[] | undefined;

// A key given twice names no single cell: it is a link that matches nothing, not one that matches the first.
const valueOf = (value: QueryValue): string | null | "repeated" => {
  if (Array.isArray(value)) return "repeated";
  return typeof value === "string" && value.length > 0 ? value : null;
};

/** The link in a `/terminals` query, or null when the query carries neither key. */
export function gridDeepLinkOf(query: LocationQuery): GridDeepLink | null {
  if (!(HOST_KEY in query) && !(SESSION_KEY in query)) return null;
  const host = valueOf(query[HOST_KEY]);
  const session = valueOf(query[SESSION_KEY]);
  if (host === "repeated" || session === "repeated") return { valid: false };
  return { valid: true, host, session };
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
