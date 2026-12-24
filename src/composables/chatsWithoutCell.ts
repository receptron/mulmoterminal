// Sessions started from this page that the full grid had no cell for, kept until they get one or the user dismisses them.
import { shallowRef } from "vue";
import type { SpawnedChatRequest } from "./useSpawnedChat";

export const chatsWithoutCell = shallowRef<readonly SpawnedChatRequest[]>([]);

/** They have a cell now, however they came by it. */
export function forgetWithoutCell(ids: readonly string[]): void {
  const left = chatsWithoutCell.value.filter(({ id }) => !ids.includes(id));
  if (left.length < chatsWithoutCell.value.length) chatsWithoutCell.value = left;
}

/** `cwd` is where the session runs, if known. One opened later can have ended, and is found only from there, so it is kept as
 *  a session the user reopens. It is shown when it is opened, wherever it was started from. */
export function keepWithoutCell(request: SpawnedChatRequest, cwd: string | undefined): void {
  const resumedIn = request.resumedIn ?? cwd;
  const kept: SpawnedChatRequest = { ...request, behind: false, ...(resumedIn === undefined ? {} : { resumedIn }) };
  const waiting = chatsWithoutCell.value;
  const known = waiting.some(({ id }) => id === request.id);
  chatsWithoutCell.value = known ? waiting.map((other) => (other.id === request.id ? kept : other)) : [...waiting, kept];
}

export function dismissWithoutCell(): void {
  chatsWithoutCell.value = [];
}
