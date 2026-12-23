import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { createWholeListSaver, wholeListSavesSettled } from "../../../src/composables/wholeListSaver";

type Answer = { ok: true; value: unknown } | { ok: false; mayBeSaved?: boolean };
const server = vi.hoisted(() => ({ sent: [] as unknown[], answers: [] as ((answer: Answer) => void)[] }));
vi.mock("../../../src/composables/postConfigField", () => ({
  postConfigField: (_field: string, value: unknown) => {
    server.sent.push(value);
    return new Promise<Answer>((resolve) => server.answers.push(resolve));
  },
}));

const readStrings = (echo: unknown): string[] => (Array.isArray(echo) ? echo.filter((item) => typeof item === "string") : []);
const answer = async (index: number, reply: Answer) => {
  server.answers[index](reply);
  await flushPromises();
};
const taken = (value: unknown): Answer => ({ ok: true, value });
const REFUSED: Answer = { ok: false };
const UNCONFIRMED: Answer = { ok: false, mayBeSaved: true };
const setup = (initial: string[]) => {
  const stored = ref(initial);
  return { stored, ...createWholeListSaver<string[]>("kinds", stored, readStrings) };
};

const random = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
};

/** One generated run against a stand-in file, from the first config read on. */
async function playOut(seed: number, steps: number) {
  server.sent.length = 0;
  server.answers.length = 0;
  const pick = random(seed);
  const { edited, save, startRead } = setup([]);
  const everHeld = new Set(["x"]);
  let file = ["x"];
  let answered = 0;
  let deliver: (() => void) | null = null;
  startRead()(file);

  const add = () => void save([...edited.value, `item${server.sent.length}-${pick(1e6)}`]);
  const reply = async (kind: number) => {
    if (answered === server.answers.length) return;
    const sent = readStrings(server.sent[answered]);
    const { landed, said } = [
      { landed: true, said: taken(sent) },
      { landed: true, said: UNCONFIRMED },
      { landed: false, said: UNCONFIRMED },
      { landed: false, said: REFUSED },
    ][kind];
    if (landed) file = sent;
    if (landed) sent.forEach((item) => everHeld.add(item));
    await answer(answered++, said);
  };
  const read = () => {
    if (deliver) deliver();
    const adopt = startRead();
    const seen = file;
    deliver = () => adopt(seen);
  };

  for (let step = 0; step < steps; step++) {
    await [async () => add(), async () => read(), () => reply(pick(4))][pick(3)]();
    await flushPromises();
  }
  while (answered < server.answers.length) await reply(0);
  add();
  await flushPromises();
  await reply(0);
  return { lost: [...everHeld].filter((item) => !file.includes(item)) };
}

beforeEach(() => {
  server.sent.length = 0;
  server.answers.length = 0;
});

describe("createWholeListSaver", () => {
  it("shows the edit at once, and stores what the server echoed", async () => {
    const { stored, edited, save } = setup(["a"]);
    const saved = save(["a", "b"]);
    await flushPromises();
    expect(edited.value).toEqual(["a", "b"]);
    expect(stored.value).toEqual(["a"]);
    await answer(0, taken(["b", 7]));
    expect(await saved).toBe(true);
    expect(stored.value).toEqual(["b"]);
    expect(edited.value).toEqual(["b"]);
  });

  it("goes back to the stored value when refused", async () => {
    const { stored, edited, save } = setup(["a"]);
    const saved = save([]);
    await flushPromises();
    await answer(0, REFUSED);
    expect(await saved).toBe(false);
    expect(stored.value).toEqual(["a"]);
    expect(edited.value).toEqual(["a"]);
  });

  it("sends the next save only once the one before has answered", async () => {
    const { save } = setup(["a", "b"]);
    void save(["b"]);
    void save([]);
    await flushPromises();
    expect(server.sent).toEqual([["b"]]);
    await answer(0, taken(["b"]));
    expect(server.sent).toEqual([["b"], []]);
    await answer(1, taken([]));
  });

  it.each([
    { name: "refused then taken", first: REFUSED, between: ["a", "b"], second: taken([]), end: [] },
    { name: "taken then refused", first: taken(["b"]), between: ["b"], second: REFUSED, end: ["b"] },
    { name: "both refused", first: REFUSED, between: ["a", "b"], second: REFUSED, end: ["a", "b"] },
    { name: "both taken", first: taken(["b"]), between: ["b"], second: taken([]), end: [] },
  ])("stores each answer as it comes, and shows the last edit until all have: $name", async ({ first, between, second, end }) => {
    const { stored, edited, save } = setup(["a", "b"]);
    const firstSaved = save(["b"]);
    const secondSaved = save([]);
    await flushPromises();
    await answer(0, first);
    expect(await firstSaved).toBe(first.ok);
    expect(stored.value).toEqual(between);
    expect(edited.value).toEqual([]);
    await answer(1, second);
    expect(await secondSaved).toBe(second.ok);
    expect(stored.value).toEqual(end);
    expect(edited.value).toEqual(end);
  });

  it("keeps showing the edit when the config is read while its save is under way", async () => {
    const { stored, edited, save } = setup(["a"]);
    void save([]);
    await flushPromises();
    stored.value = ["c"];
    expect(edited.value).toEqual([]);
    await answer(0, REFUSED);
    expect(edited.value).toEqual(["c"]);
  });

  it("is settled only once every save has answered, one asked for during the wait included", async () => {
    const one = setup([]);
    const other = setup([]);
    const settled = vi.fn();
    void one.save(["a"]);
    void wholeListSavesSettled().then(settled);
    await flushPromises();
    void other.save(["b"]);
    await flushPromises();
    await answer(0, REFUSED);
    expect(settled).not.toHaveBeenCalled();
    await answer(1, taken(["b"]));
    expect(settled).toHaveBeenCalledOnce();
  });

  // Nothing shown before the first read came from the server, so an edit built on it would drop what the file has.
  describe("when the first config read arrives while an edit made before it is under way", () => {
    const readWhileSaving = async (earlier: string[][]) => {
      const saver = setup([]);
      const adopt = saver.startRead();
      earlier.forEach((next) => void saver.save(next));
      await flushPromises();
      adopt(["x"]);
      return saver;
    };

    it.each([
      { name: "refused", reply: REFUSED },
      { name: "unconfirmed", reply: UNCONFIRMED },
    ])("builds the next edit on the read, before and after the earlier one is $name", async ({ reply }) => {
      const { edited, save } = await readWhileSaving([["a"]]);
      expect(edited.value).toEqual(["x"]);
      await answer(0, reply);
      expect(edited.value).toEqual(["x"]);
      void save([...edited.value, "b"]);
      await flushPromises();
      expect(edited.value).toEqual(["x", "b"]);
      await answer(1, UNCONFIRMED);
      expect(edited.value).toEqual(["x", "b"]);
    });

    it("keeps an edit made since the read while the earlier ones are answered", async () => {
      const { edited, save } = await readWhileSaving([["a"], ["a", "b"]]);
      void save([...edited.value, "c"]);
      await answer(0, UNCONFIRMED);
      await answer(1, taken(["a", "b"]));
      expect(edited.value).toEqual(["x", "c"]);
      expect(server.sent.at(-1)).toEqual(["x", "c"]);
      await answer(2, taken(["x", "c"]));
      expect(edited.value).toEqual(["x", "c"]);
    });

    it("keeps an unconfirmed edit built on one the server took, with no read in between", async () => {
      const { edited, save } = setup([]);
      void save(["a"]);
      void save(["a", "b"]);
      await flushPromises();
      await answer(0, taken(["a"]));
      await answer(1, UNCONFIRMED);
      expect(edited.value).toEqual(["a", "b"]);
    });
  });

  describe("after a save that may or may not have landed", () => {
    const unconfirmed = async () => {
      const saver = setup([]);
      void saver.save(["a"]);
      await flushPromises();
      await answer(0, UNCONFIRMED);
      return saver;
    };

    it("keeps it for the next edit to build on, without storing it", async () => {
      const { stored, edited } = await unconfirmed();
      expect(edited.value).toEqual(["a"]);
      expect(stored.value).toEqual([]);
    });

    it("goes back to it when the next edit is refused", async () => {
      const { edited, save } = await unconfirmed();
      void save(["a", "b"]);
      await flushPromises();
      await answer(1, REFUSED);
      expect(edited.value).toEqual(["a"]);
    });

    it("follows what the server has once a later save is taken", async () => {
      const { edited, save } = await unconfirmed();
      void save(["a", "b"]);
      await flushPromises();
      await answer(1, taken(["b"]));
      expect(edited.value).toEqual(["b"]);
    });

    it("follows a config read that started after it", async () => {
      const { edited, startRead } = await unconfirmed();
      startRead()(["c"]);
      expect(edited.value).toEqual(["c"]);
    });

    // Nothing here has come from the server yet, so an edit built on it would save without its entries.
    it("takes the first config read of all, even one that started before it", async () => {
      const { stored, edited, save, startRead } = setup([]);
      const adopt = startRead();
      void save(["a"]);
      await flushPromises();
      await answer(0, UNCONFIRMED);
      adopt(["x"]);
      expect(stored.value).toEqual(["x"]);
      expect(edited.value).toEqual(["x"]);
    });

    it("leaves out a config read that started before it", async () => {
      const { stored, edited, save, startRead } = setup([]);
      startRead()([]);
      const adopt = startRead();
      void save(["a"]);
      await flushPromises();
      await answer(0, UNCONFIRMED);
      adopt(["c"]);
      expect(stored.value).toEqual([]);
      expect(edited.value).toEqual(["a"]);
    });
  });

  // Additions only, so whatever the file has held must still be there at the end.
  it("loses nothing the file held, in any order of edits, answers and config reads after the first", async () => {
    const SEQUENCES = 100;
    const STEPS = 14;
    for (const seed of Array.from({ length: SEQUENCES }, (_, index) => index + 1)) {
      const held = await playOut(seed, STEPS);
      expect(held.lost, `seed ${seed}`).toEqual([]);
    }
  });
});
