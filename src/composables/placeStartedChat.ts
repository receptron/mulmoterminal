// Places a session that took a while to start: shown where the user still is where they asked for it, and otherwise given its
// cell while the screen, the enlarged cell and the keyboard stay with what they went to. One the full grid has no cell for is
// kept for the user to open (NoCellBar.vue).
import { chatsWithoutCell, forgetWithoutCell, keepWithoutCell } from "./chatsWithoutCell";
import { placeSpawnedChat, type PlaceOptions, type SpawnedChatRequest } from "./useSpawnedChat";
import { noteShown, onScreenNow, stillOnScreen, type OnScreen } from "./onScreen";

export interface StartedOptions extends PlaceOptions {
  /** Where the session runs, if the server said. */
  cwd?: string | undefined;
}

/** `asked` is the screen when it was asked for (`onScreenNow`), noted before the wait. Returns whether the grid took it. */
export function placeStartedChat(request: SpawnedChatRequest, asked: OnScreen, { cwd, ...opts }: StartedOptions = {}): boolean {
  const here = stillOnScreen(asked);
  const placed = here ? placeSpawnedChat(request, opts) : placeSpawnedChat({ ...request, aside: true }, { reveal: false });
  if (placed) forgetWithoutCell([request.id]);
  else keepWithoutCell(request, cwd);
  // One placed behind another screen is not shown.
  if (placed && here && !request.behind) noteShown();
  return placed;
}

/** Opens the sessions that had no cell, as many as there is room for now. The rest stay kept. */
export function openWithoutCell(): void {
  chatsWithoutCell.value.every((request) => placeStartedChat(request, onScreenNow()));
}
