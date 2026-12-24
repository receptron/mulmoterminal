// Opens the sessions the full grid had no cell for (NoCellBar.vue).
import { ref } from "vue";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { isRecord } from "../../common/isRecord";
import { chatsWithoutCell, forgetNotOpened, giveUpOpening, uncheckedChats, type WaitingChat } from "./chatsWithoutCell";
import { onScreenNow, stillOnScreen } from "./onScreen";
import { placeStartedChat } from "./placeStartedChat";
import { readResumableList, readSessionOccupancy } from "./useDirLists";
import { usePubSub } from "./usePubSub";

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
  const row = list?.sessions.find((session) => session.id === id);
  // Not listed is not ended: the list is capped, and some agents save a conversation under an id of their own.
  if (row === undefined) return "unchecked";
  return row.attached ? "elsewhere" : "open";
}

/** The answers about `chats`. One whose session ended while the others were awaited is out of date. */
async function checkedAll(chats: readonly WaitingChat[]): Promise<{ chat: WaitingChat; state: Openable }[]> {
  const ended = new Set<unknown>();
  const { subscribe } = usePubSub();
  const stops = [
    subscribe("sessions", (data) => isRecord(data) && data.event === "closed" && ended.add(data.id)),
    subscribe(CELL_CLOSE_CHANNEL, (data) => isCellCloseEvent(data) && ended.add(data.sessionId)),
  ];
  try {
    const states = await Promise.all(chats.map(({ request }) => openable(request)));
    return chats.map((chat, n) => ({ chat, state: ended.has(chat.request.id) ? "unchecked" : (states[n] ?? "unchecked") }));
  } finally {
    stops.forEach((stop) => stop());
  }
}

export const openingWithoutCell = ref(false);

/** As many as there is room for now. The rest stay kept, as do those that could not be checked. */
export async function openWithoutCell(): Promise<void> {
  if (openingWithoutCell.value) return;
  openingWithoutCell.value = true;
  forgetNotOpened();
  const screen = onScreenNow();
  const answers = await checkedAll(chatsWithoutCell.value).finally(() => (openingWithoutCell.value = false));
  // One of them given its cell or dismissed meanwhile. By the entry, as the same session can be waiting anew.
  const waiting = answers.filter(({ chat }) => chatsWithoutCell.value.includes(chat));
  waiting.forEach(({ chat, state }) => (state === "ended" || state === "elsewhere") && giveUpOpening(chat, state));
  uncheckedChats.value = waiting.filter(({ state }) => state === "unchecked").map(({ chat }) => chat);
  const here = stillOnScreen(screen);
  // Each one shown changes the screen, which is not the user going elsewhere.
  waiting.filter(({ state }) => state === "open").every(({ chat }) => placeStartedChat(chat.request, here ? onScreenNow() : screen, chat));
}
