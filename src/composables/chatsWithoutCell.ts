// Sessions started from this page that the full grid had no cell for, kept until they get one or the user dismisses them.
import { shallowRef } from "vue";
import { holdCollectionChat } from "./collectionChatSessions";
import type { SpawnedChatRequest } from "./useSpawnedChat";

export interface WaitingChat {
  request: SpawnedChatRequest;
  /** The collection it was started from, whose pane lists it once it has a cell. */
  filingKey: string | null;
}

/** Sessions the user asked to open that were not: they ended, another window or tab has them, or the server did not say. */
export interface NotOpened {
  ended: number;
  elsewhere: number;
  unchecked: number;
}
const NONE: NotOpened = { ended: 0, elsewhere: 0, unchecked: 0 };

export const chatsWithoutCell = shallowRef<readonly WaitingChat[]>([]);
export const chatsNotOpened = shallowRef<NotOpened>(NONE);

const isWaiting = (id: string): boolean => chatsWithoutCell.value.some(({ request }) => request.id === id);

const removeWaiting = (ids: readonly string[]): readonly WaitingChat[] => {
  const removed = chatsWithoutCell.value.filter(({ request }) => ids.includes(request.id));
  if (removed.length > 0) chatsWithoutCell.value = chatsWithoutCell.value.filter((chat) => !removed.includes(chat));
  return removed;
};

/** They have a cell now, however they came by it. */
export function gotCell(ids: readonly string[]): void {
  removeWaiting(ids).forEach(({ request, filingKey }) => filingKey && holdCollectionChat(filingKey, request, { show: false }));
}

/** One already waiting keeps its place. It is shown when it is opened, wherever it was started from. */
export function keepWithoutCell(request: SpawnedChatRequest, filingKey: string | null): void {
  if (!isWaiting(request.id)) chatsWithoutCell.value = [...chatsWithoutCell.value, { request: { ...request, behind: false, turnsPage: true }, filingKey }];
}

export function giveUpOpening(chat: WaitingChat, why: "ended" | "elsewhere"): void {
  removeWaiting([chat.request.id]);
  chatsNotOpened.value = { ...chatsNotOpened.value, [why]: chatsNotOpened.value[why] + 1 };
}

export function couldNotCheck(unchecked: number): void {
  chatsNotOpened.value = { ...chatsNotOpened.value, unchecked };
}

export function forgetNotOpened(): void {
  chatsNotOpened.value = NONE;
}

export function dismissWithoutCell(): void {
  chatsWithoutCell.value = [];
  forgetNotOpened();
}
