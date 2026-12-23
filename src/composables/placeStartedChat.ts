// Places a session that took a while to start: shown where the user still is where they asked for it, and otherwise given its
// cell while the screen, the enlarged cell and the keyboard stay with what they went to.
import { placeSpawnedChat, type PlaceOptions, type SpawnedChatRequest } from "./useSpawnedChat";
import { noteShown, stillOnScreen, type OnScreen } from "./onScreen";

/** `asked` is the screen when it was asked for (`onScreenNow`), noted before the wait. Returns whether the grid took it. */
export function placeStartedChat(request: SpawnedChatRequest, asked: OnScreen, opts: PlaceOptions = {}): boolean {
  if (!stillOnScreen(asked)) return placeSpawnedChat({ ...request, aside: true }, { reveal: false });
  const placed = placeSpawnedChat(request, opts);
  // One placed behind another screen is not shown.
  if (placed && !request.behind) noteShown();
  return placed;
}
