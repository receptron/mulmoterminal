import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { createWholeListSaver } from "../../../src/composables/wholeListSaver";

type Answer = { ok: true; value: unknown } | { ok: false };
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
const setup = (initial: string[]) => {
  const stored = ref(initial);
  const save = createWholeListSaver<string[]>("kinds", stored, readStrings, (list) => [...list]);
  return { stored, save };
};

beforeEach(() => {
  server.sent.length = 0;
  server.answers.length = 0;
});

describe("createWholeListSaver", () => {
  it("stores what the server echoed, and says it was taken", async () => {
    const { stored, save } = setup(["a"]);
    const saved = save(["a", "b"]);
    await flushPromises();
    await answer(0, { ok: true, value: ["b", 7] });
    expect(await saved).toBe(true);
    expect(stored.value).toEqual(["b"]);
  });

  it("hands out the stored value as a new object when refused", async () => {
    const { stored, save } = setup(["a"]);
    const before = stored.value;
    const saved = save([]);
    await flushPromises();
    await answer(0, { ok: false });
    expect(await saved).toBe(false);
    expect(stored.value).toEqual(["a"]);
    expect(stored.value).not.toBe(before);
  });

  it("sends the next save only once the one before has answered", async () => {
    const { save } = setup(["a", "b"]);
    void save(["b"]);
    void save([]);
    await flushPromises();
    expect(server.sent).toEqual([["b"]]);
    await answer(0, { ok: true, value: ["b"] });
    expect(server.sent).toEqual([["b"], []]);
  });

  it.each([
    ["refused then taken", false, true, []],
    ["taken then refused", true, false, ["b"]],
    ["both refused", false, false, ["a", "b"]],
    ["both taken", true, true, []],
  ])("leaves the stored value alone until the last answer: %s", async (_name, firstOk, secondOk, expected) => {
    const { stored, save } = setup(["a", "b"]);
    const before = stored.value;
    void save(["b"]);
    void save([]);
    await flushPromises();
    await answer(0, firstOk ? { ok: true, value: ["b"] } : { ok: false });
    expect(stored.value).toBe(before);
    await answer(1, secondOk ? { ok: true, value: [] } : { ok: false });
    expect(stored.value).toEqual(expected);
  });

  it("goes back to a value read from the config while the refused save was under way", async () => {
    const { stored, save } = setup(["a"]);
    void save([]);
    await flushPromises();
    stored.value = ["c"];
    await answer(0, { ok: false });
    expect(stored.value).toEqual(["c"]);
  });

  it("does not carry a taken value into a later refusal", async () => {
    const { stored, save } = setup(["a"]);
    void save(["b"]);
    await flushPromises();
    await answer(0, { ok: true, value: ["b"] });
    stored.value = ["c"];
    void save([]);
    await flushPromises();
    await answer(1, { ok: false });
    expect(stored.value).toEqual(["c"]);
  });
});
