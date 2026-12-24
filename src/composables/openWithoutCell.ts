// Opens the sessions the full grid had no cell for (NoCellBar.vue).
import { ref } from "vue";
import { chatsWithoutCell, forgetNotOpened, giveUpOpening, uncheckedChats, type WaitingChat } from "./chatsWithoutCell";
import { onScreenNow, stillOnScreen } from "./onScreen";
import { placeStartedChat } from "./placeStartedChat";
import { readResumableList, readSessionOccupancy } from "./useDirLists";

type Openable = "open" | "ended" | "elsewhere" | "unchecked";

/** Opened only when the server shows it is there to go on with: it runs, or its directory lists its conversation. Attaching to
 *  one that is neither starts an empty session in its place. */
async function openable({ id, agent, resumedIn }: WaitingChat["request"]): Promise<Openable> {
  const occupancy = await readSessionOccupancy(id);
  if (occupancy === null) return "unchecked";
  if (occupancy.attached) return "elsewhere";
  if (occupancy.runningKey !== null) return "open";
  if (resumedIn === undefined) return "ended";
  const list = await readResumableList(resumedIn, agent);
  if (list === null) return "unchecked";
  const row = list.sessions.find((session) => session.id === id);
  if (row === undefined) return "ended";
  return row.attached ? "elsewhere" : "open";
}

const checked = async (chat: WaitingChat) => ({ chat, state: await openable(chat.request) });

export const openingWithoutCell = ref(false);

/** As many as there is room for now. The rest stay kept, as do those that could not be checked. */
export async function openWithoutCell(): Promise<void> {
  if (openingWithoutCell.value) return;
  openingWithoutCell.value = true;
  forgetNotOpened();
  const screen = onScreenNow();
  const answers = await Promise.all(chatsWithoutCell.value.map(checked)).finally(() => (openingWithoutCell.value = false));
  // One of them given its cell or dismissed meanwhile. By the entry, as the same session can be waiting anew.
  const waiting = answers.filter(({ chat }) => chatsWithoutCell.value.includes(chat));
  waiting.forEach(({ chat, state }) => (state === "ended" || state === "elsewhere") && giveUpOpening(chat, state));
  uncheckedChats.value = waiting.filter(({ state }) => state === "unchecked").map(({ chat }) => chat);
  const here = stillOnScreen(screen);
  // Each one shown changes the screen, which is not the user going elsewhere.
  waiting.filter(({ state }) => state === "open").every(({ chat }) => placeStartedChat(chat.request, here ? onScreenNow() : screen, chat));
}
