import { computed, shallowRef, type Ref } from "vue";
import { configSaveFailedSince, configSaveTicket, newSaveDraft } from "./configSaveFailure";
import { postConfigField } from "./postConfigField";

let latest: Promise<unknown> = Promise.resolve();

/** Once no save of a whole list is waiting or under way, one asked for during the wait included. */
export async function wholeListSavesSettled(): Promise<void> {
  const seen = latest;
  await seen;
  if (seen !== latest) await wholeListSavesSettled();
}

/** For what takes this page away, and with it a save still waiting its turn and the reason one failed.
 *  False when one failed during the wait. */
export async function wholeListSavesWentWell(): Promise<boolean> {
  const waitedFrom = configSaveTicket();
  await wholeListSavesSettled();
  return !configSaveFailedSince(waitedFrom);
}

// Saves a config field whose every edit sends the WHOLE value. `stored` is what the server has taken,
// and moves with each answer. `edited` is what a settings control shows and builds the next edit from:
// the last value sent while any save is under way, so that an answer to an earlier one, or a section
// opened in between, does not drop it. Once nothing is under way it is `stored` again, which is also
// what puts a refused edit back. A save that may have landed is not put back: the next edit, built
// without it, would take it off the disk.
export function createWholeListSaver<T extends object>(field: string, stored: Ref<T>, read: (echo: unknown) => T) {
  let previous: Promise<unknown> = Promise.resolve();
  let underWay = 0;
  let landed = 0;
  let heardFromServer = false;
  let base = {}; // what edits are built on: a new one from the first read, as those before it lack what the file has
  // One for good: `edited` hands an edit under way to a section opened since, so none starts without it.
  const draft = newSaveDraft();
  const lastSent: Ref<T | null> = shallowRef<T | null>(null);
  const unconfirmed: Ref<T | null> = shallowRef<T | null>(null);
  const edited = computed<T>(() => lastSent.value ?? unconfirmed.value ?? stored.value);

  const confirm = (value: T): void => {
    stored.value = value;
    unconfirmed.value = null;
    heardFromServer = true;
  };

  const forgetEdits = (): void => {
    base = {};
    lastSent.value = null;
  };

  const saveNext = async (next: T): Promise<boolean> => {
    const askedAt = configSaveTicket();
    const builtOn = base;
    underWay += 1;
    lastSent.value = next;
    // One at a time, so the server ends on the value sent last.
    const sent = previous.then(() => postConfigField(field, next, { askedAt, draft }));
    previous = sent;
    const answer = await sent;
    if (answer.ok || answer.mayBeSaved) landed += 1;
    if (answer.ok) confirm(read(answer.value));
    else if (answer.mayBeSaved && builtOn === base) unconfirmed.value = next;
    underWay -= 1;
    if (underWay === 0) lastSent.value = null;
    return answer.ok;
  };

  const save = (next: T): Promise<boolean> => {
    const saved = saveNext(next);
    latest = Promise.allSettled([latest, saved]).then(() => undefined);
    return saved;
  };

  /** Call before a config read starts, and hand what it brought to the result. A save that landed
   *  meanwhile, or may have, is newer than the read, which is then left out: but not the
   *  first word from the server, without which the next edit would be sent lacking what it has. */
  const startRead = () => {
    const landedBefore = landed;
    return (value: T): void => {
      if (heardFromServer && landed !== landedBefore) return;
      if (!heardFromServer) forgetEdits();
      confirm(value);
    };
  };

  return { save, edited, startRead };
}
