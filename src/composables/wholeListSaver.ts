import { computed, shallowRef, type Ref } from "vue";
import { configSaveTicket, newSaveDraft } from "./configSaveFailure";
import { postConfigField } from "./postConfigField";

// Saves a config field whose every edit sends the WHOLE value. `stored` is what the server has taken,
// and moves with each answer. `edited` is what a settings control shows and builds the next edit from:
// the last value sent while any save is under way, so that an answer to an earlier one, or a section
// opened in between, does not drop it. Once nothing is under way it is `stored` again, which is also
// what puts a refused edit back.
export function createWholeListSaver<T extends object>(field: string, stored: Ref<T>, read: (echo: unknown) => T) {
  let previous: Promise<unknown> = Promise.resolve();
  let underWay = 0;
  // One for good: `edited` hands an edit under way to a section opened since, so none starts without it.
  const draft = newSaveDraft();
  const lastSent: Ref<T | null> = shallowRef<T | null>(null);
  const edited = computed<T>(() => lastSent.value ?? stored.value);

  const save = async (next: T): Promise<boolean> => {
    const askedAt = configSaveTicket();
    underWay += 1;
    lastSent.value = next;
    // One at a time, so the server ends on the value sent last.
    const sent = previous.then(() => postConfigField(field, next, { askedAt, draft }));
    previous = sent;
    const answer = await sent;
    if (answer.ok) stored.value = read(answer.value);
    underWay -= 1;
    if (underWay === 0) lastSent.value = null;
    return answer.ok;
  };

  return { save, edited };
}
