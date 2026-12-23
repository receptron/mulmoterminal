import type { Ref } from "vue";
import { postConfigField } from "./postConfigField";

// Saves a config field whose every edit sends the WHOLE value, for a section that edits its own mirror
// of `stored`. Writing `stored` resets that mirror, so it is written once, after the last save under way
// has answered: any sooner would drop an edit made since. It gets a new object even when nothing was
// taken, because that is what makes the mirror go back.
export function createWholeListSaver<T extends object>(field: string, stored: Ref<T>, read: (echo: unknown) => T, copy: (value: T) => T) {
  let previous: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  let taken: T | null = null;

  return async (next: T): Promise<boolean> => {
    waiting += 1;
    // One at a time, so the server ends on the value sent last.
    const sent = previous.then(() => postConfigField(field, next));
    previous = sent;
    const answer = await sent;
    if (answer.ok) taken = read(answer.value);
    waiting -= 1;
    if (waiting === 0) {
      stored.value = copy(taken ?? stored.value);
      taken = null;
    }
    return answer.ok;
  };
}
