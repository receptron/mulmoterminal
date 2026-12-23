// What the user has in front of them, noted when something that takes a while is asked for: what comes of it takes the
// screen only when they are still there (useChatLauncher.ts).
import { router } from "../router";
import { officeGrid } from "./officeChats";

export interface OnScreen {
  place: unknown;
  /** The enlarged cell, and the page of the tiled grid. Null while there is no grid. */
  expanded: number | null;
  page: number | null;
}

export function onScreenNow(): OnScreen {
  const grid = officeGrid()?.state.value;
  return { place: router.currentRoute.value.name, expanded: grid?.expanded ?? null, page: grid?.page ?? null };
}

export function stillOnScreen(seen: OnScreen): boolean {
  const now = onScreenNow();
  return now.place === seen.place && now.expanded === seen.expanded && now.page === seen.page;
}
