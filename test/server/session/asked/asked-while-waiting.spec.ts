// @vitest-environment node
// What becomes of the questions (#4229) when something else happens while the disk is slow or an answer is on its way.
import { describe, expect, it, vi } from "vitest";
import type { AskRequest } from "../../../../common/askUser";
import { createAskedQuestions, type AskedQuestions, type SendOutcome } from "../../../../server/session/asked/asked-questions";

const REQUEST: AskRequest = {
  decision: "Which side?",
  background: "x",
  options: [
    { label: "Left", consequence: "x" },
    { label: "Right", consequence: "y" },
  ],
  recommended: 0,
  reason: "x",
  figure: null,
};

/** Waits at each read and write while it is held. */
function slowDisk() {
  let content = "null";
  let failing = false;
  let waiting: (() => void)[] | null = null;
  const turn = () => new Promise<void>((resolve) => (waiting ? waiting.push(resolve) : resolve()));
  return {
    file: {
      read: async (): Promise<unknown> => turn().then(() => JSON.parse(content)),
      write: async (questions: unknown): Promise<void> => {
        await turn();
        if (failing) {
          failing = false;
          throw new Error("disk full");
        }
        content = JSON.stringify(questions);
      },
    },
    saved: (): unknown => JSON.parse(content),
    hold: () => {
      waiting = [];
    },
    release: () => {
      const held = waiting ?? [];
      waiting = null;
      held.forEach((go) => go());
    },
    failNext: () => {
      failing = true;
    },
  };
}
const idOf = async (asked: AskedQuestions, session = "s1") => (await asked.of(session))?.id ?? "";
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("an operation that waits for the disk goes by the conversation the session is in once it is carried out", () => {
  const send = vi.fn(async (): Promise<SendOutcome> => "sent");
  type Operation = (asked: AskedQuestions, id: string) => Promise<unknown>;
  const OPERATIONS: [string, Operation, unknown, (id: string) => unknown][] = [
    ["ask", async (asked) => (await asked.ask("s1", { ...REQUEST, decision: "Which colour?" }))?.decision ?? null, null, () => "Which colour?"],
    ["of", async (asked) => (await asked.of("s1"))?.id ?? null, null, (id) => id],
    ["all", async (asked) => (await asked.all()).map(({ id }) => id), [], (id) => [id]],
    ["settle", (asked, id) => asked.settle({ session: "s1", id, attempts: 0 }, send), "gone", () => "sent"],
    ["putAway", (asked, id) => asked.putAway({ session: "s1", id, attempts: 0 }), "gone", () => null],
  ];
  it.each(OPERATIONS)("%s", async (_name, operation, elsewhere, here) => {
    for (const isLeft of [true, false]) {
      send.mockClear();
      let conversation: number | undefined;
      const disk = slowDisk();
      const start = () => createAskedQuestions(disk.file, () => conversation);
      const first = start();
      await first.ask("s1", REQUEST);
      const [id, before] = [await idOf(first), disk.saved()];
      const asked = start();
      conversation = isLeft ? undefined : 5;
      disk.hold();
      const result = operation(asked, id);
      await settled();
      conversation = isLeft ? 5 : undefined;
      disk.release();
      expect(await result).toEqual(isLeft ? elsewhere : here(id));
      if (!isLeft) continue;
      expect(send).not.toHaveBeenCalled();
      expect(disk.saved()).toEqual(before);
    }
  });
});

it("keeps the time at which a question was put, however long it took to save", async () => {
  let clock = 7;
  const disk = slowDisk();
  const asked = createAskedQuestions(disk.file, undefined, () => clock);
  disk.hold();
  const asking = asked.ask("s1", REQUEST);
  await settled();
  clock = 99;
  disk.release();
  expect(await asking).toMatchObject({ askedAtMs: 7 });
});

it("loses none of the questions that several sessions put and drop at once", async () => {
  const disk = slowDisk();
  await createAskedQuestions(disk.file).ask("old", REQUEST);
  const asked = createAskedQuestions(disk.file);
  disk.hold();
  const all = Promise.all([asked.ask("s1", REQUEST), asked.forget("old"), asked.ask("s2", REQUEST), asked.sessions()]);
  await settled();
  disk.release();
  expect((await all)[3]).toEqual(["s1", "s2"]);
  expect(await createAskedQuestions(disk.file).sessions()).toEqual(["s1", "s2"]);
});

it.each<[string, () => Promise<SendOutcome>]>([
  ["sent", async () => "sent"],
  ["undelivered", async () => "undelivered"],
  ["unknown", async () => "unknown"],
  ["broken off", async () => Promise.reject(new Error("no"))],
])("does not bring back the question of a session closed while its answer was %s", async (_name, end) => {
  const disk = slowDisk();
  const asked = createAskedQuestions(disk.file);
  await asked.ask("s1", REQUEST);
  await asked.settle({ session: "s1", id: await idOf(asked), attempts: 0 }, async () => {
    await asked.forget("s1");
    return end();
  });
  expect(await asked.sessions()).toEqual([]);
  expect(await createAskedQuestions(disk.file).sessions()).toEqual([]);
});

it.each<[SendOutcome, unknown[]]>([
  ["sent", []],
  ["undelivered", [{ session: "s1", status: "undelivered", attempts: 1 }]],
])("saves that an answer was %s with the next question, where it could not be saved by itself", async (outcome, left) => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const disk = slowDisk();
  const asked = createAskedQuestions(disk.file);
  await asked.ask("s1", REQUEST);
  await asked.settle({ session: "s1", id: await idOf(asked), attempts: 0 }, async () => {
    disk.failNext();
    return outcome;
  });
  expect(disk.saved()).toMatchObject([{ session: "s1", status: "sending" }]);
  await asked.ask("s2", REQUEST);
  expect(await createAskedQuestions(disk.file).all()).toMatchObject([...left, { session: "s2", status: "open" }]);
});

it("is not idle until a question dropped is off the disk", async () => {
  const disk = slowDisk();
  const asked = createAskedQuestions(disk.file);
  await asked.ask("s1", REQUEST);
  disk.hold();
  void asked.forget("s1").catch(() => undefined);
  const idle = asked.idle().then(() => disk.saved());
  await settled();
  disk.release();
  expect(await idle).toEqual([]);
});
