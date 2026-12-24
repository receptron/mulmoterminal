// Sessions started from this page that the full grid had no cell for, kept until they get one or the user dismisses them.
import { shallowRef } from "vue";
import { holdCollectionChat } from "./collectionChatSessions";
import type { SpawnedChatRequest } from "./useSpawnedChat";

export interface WaitingChat {
  request: SpawnedChatRequest;
  /** The collection it was started from, whose pane lists it once it has a cell. */
  filingKey: string | null;
}

/** Sessions the user asked to open that were not: they ended, or another window or tab has them. */
export interface NotOpened {
  ended: number;
  elsewhere: number;
}
const NONE: NotOpened = { ended: 0, elsewhere: 0 };

export const chatsWithoutCell = shallowRef<readonly WaitingChat[]>([]);
/** Those of them the server did not answer for when they were to be opened. */
export const uncheckedChats = shallowRef<readonly WaitingChat[]>([]);
export const chatsNotOpened = shallowRef<NotOpened>(NONE);

const removeWaiting = (ids: readonly string[]): readonly WaitingChat[] => {
  const removed = chatsWithoutCell.value.filter(({ request }) => ids.includes(request.id));
  if (removed.length > 0) chatsWithoutCell.value = chatsWithoutCell.value.filter((chat) => !removed.includes(chat));
  return removed;
};

/** They have a cell now, however they came by it. */
export function gotCell(ids: readonly string[]): void {
  removeWaiting(ids).forEach(({ request, filingKey }) => filingKey && holdCollectionChat(filingKey, request, { show: false }));
}

/** One already waiting keeps its place, and goes on from where it was found since. It is shown when it is opened, wherever it was
 *  started from. */
export function keepWithoutCell(started: SpawnedChatRequest, filingKey: string | null): void {
  const request = { ...started, behind: false, turnsPage: true };
  const known = chatsWithoutCell.value.find((chat) => chat.request.id === request.id);
  if (!known) chatsWithoutCell.value = [...chatsWithoutCell.value, { request, filingKey }];
  else if (request.resumedIn !== undefined && request.resumedIn !== known.request.resumedIn) {
    const found = { request, filingKey: filingKey ?? known.filingKey };
    chatsWithoutCell.value = chatsWithoutCell.value.map((chat) => (chat === known ? found : chat));
  }
}

export function giveUpOpening(chat: WaitingChat, why: "ended" | "elsewhere"): void {
  removeWaiting([chat.request.id]);
  chatsNotOpened.value = { ...chatsNotOpened.value, [why]: chatsNotOpened.value[why] + 1 };
}

export function forgetNotOpened(): void {
  chatsNotOpened.value = NONE;
  uncheckedChats.value = [];
}

export function dismissWithoutCell(): void {
  chatsWithoutCell.value = [];
  forgetNotOpened();
}
