// Opens the sessions the full grid had no cell for (NoCellBar.vue).
import { ref } from "vue";
import { chatsWithoutCell, forgetNotOpened, giveUpOpening, isWaiting, type WaitingChat } from "./chatsWithoutCell";
import { onScreenNow, stillOnScreen } from "./onScreen";
import { placeStartedChat } from "./placeStartedChat";
import { readSessionOccupancy, type SessionOccupancyAnswer } from "./useDirLists";

type Openable = "open" | "ended" | "elsewhere" | "unknown";

/** Attaching takes a session from whoever has it, and asking for one that ended starts an empty one in its place. One the server
 *  found for the user to reopen (`resumedIn`) need not run. */
export function openable(answer: SessionOccupancyAnswer | null, isResumed: boolean): Openable {
  if (answer === null) return "unknown";
  if (answer.attached) return "elsewhere";
  return answer.runningKey || isResumed ? "open" : "ended";
}

const asked = async (chat: WaitingChat) => ({ chat, state: openable(await readSessionOccupancy(chat.request.id), chat.request.resumedIn !== undefined) });

export const openingWithoutCell = ref(false);

/** As many as there is room for now. The rest stay kept, as do those the server did not answer for. */
export async function openWithoutCell(): Promise<void> {
  if (openingWithoutCell.value) return;
  openingWithoutCell.value = true;
  forgetNotOpened();
  const screen = onScreenNow();
  const answers = await Promise.all(chatsWithoutCell.value.map(asked)).finally(() => (openingWithoutCell.value = false));
  // One of them given its cell meanwhile, or all dismissed.
  const waiting = answers.filter(({ chat }) => isWaiting(chat.request.id));
  waiting.forEach(({ chat, state }) => (state === "ended" || state === "elsewhere") && giveUpOpening(chat.request.id, state));
  const here = stillOnScreen(screen);
  // Each one shown changes the screen, which is not the user going elsewhere.
  waiting.filter(({ state }) => state === "open").every(({ chat }) => placeStartedChat(chat.request, here ? onScreenNow() : screen, chat));
}
