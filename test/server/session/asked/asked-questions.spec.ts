// @vitest-environment node
// One owner for a question and its answer (#4229): an answer goes once, and a stop in the middle is not forgotten.
import { describe, expect, it, vi } from "vitest";
import type { AskedQuestion, AskRequest } from "../../../../common/askUser";
import { createAskedQuestions, type AskedQuestions, type SendOutcome } from "../../../../server/session/asked/asked-questions";
import type { AskedQuestionsFile } from "../../../../server/session/asked/asked-store";

const REQUEST: AskRequest = {
  decision: "Which side?",
  background: "The button is new.",
  options: [
    { label: "Left", consequence: "Near the title" },
    { label: "Right", consequence: "Near the end" },
  ],
  recommended: 0,
  reason: "It is read first",
  figure: null,
};

function disk(holding: unknown = null): AskedQuestionsFile & { saved: () => unknown; failNext: () => void } {
  let content = JSON.stringify(holding);
  let failing = false;
  return {
    read: async () => JSON.parse(content),
    write: async (questions) => {
      if (failing) {
        failing = false;
        throw new Error("disk full");
      }
      content = JSON.stringify(questions);
    },
    saved: () => JSON.parse(content),
    failNext: () => (failing = true),
  };
}
const ask = async (asked: AskedQuestions, request: AskRequest, conversation?: number): Promise<AskedQuestion> => {
  const question = await asked.ask("s1", request, conversation);
  if (question === null) throw new Error("not asked");
  return question;
};
const seen = (id: string, attempts = 0) => ({ session: "s1", id, attempts });
const deferred = () => {
  let resolve = (): void => undefined;
  const promise = new Promise<null>((done) => {
    resolve = () => done(null);
  });
  return { promise, resolve: () => resolve() };
};
const sent = async (): Promise<SendOutcome> => "sent";

describe("the questions put to the user", () => {
  it("keeps one over a restart, and drops it once its answer has gone", async () => {
    const file = disk();
    const { id } = await ask(
      createAskedQuestions(file, undefined, () => 7),
      REQUEST,
    );
    const restarted = createAskedQuestions(file);
    expect(await restarted.all()).toEqual([{ ...REQUEST, id, session: "s1", askedAtMs: 7, status: "open", attempts: 0 }]);
    expect(await restarted.settle(seen(id), sent)).toBe("sent");
    expect(await createAskedQuestions(file).all()).toEqual([]);
  });

  it("writes nothing where nothing changed, which a full disk would then refuse", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await ask(asked, REQUEST);
    file.failNext();
    await asked.forget("s2");
    expect(await asked.putAway(seen("other"))).toBe("gone");
    expect(await asked.putAway(seen(id))).toBe("unsaved");
  });

  it("is idle only once what was asked for is on disk", async () => {
    const file = disk();
    const held = deferred();
    const asked = createAskedQuestions({ ...file, write: (questions) => held.promise.then(() => file.write(questions)) });
    const asking = ask(asked, REQUEST);
    const idle = asked.idle().then(() => file.saved());
    held.resolve();
    expect(await idle).toHaveLength(1);
    await asking;
  });

  it("sends an answer once, whichever of two comes first", async () => {
    const asked = createAskedQuestions(disk());
    const { id } = await ask(asked, REQUEST);
    const send = vi.fn(sent);
    expect((await Promise.all([asked.settle(seen(id), send), asked.settle(seen(id), send)])).sort()).toEqual(["sending", "sent"]);
    expect(await asked.settle(seen(id), send)).toBe("gone");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("has the send on disk before a key is typed, and reads a stop in the middle as unknown", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await ask(asked, REQUEST);
    let restartedSees: unknown;
    await asked.settle(seen(id), async () => {
      restartedSees = (await createAskedQuestions(file).of("s1"))?.status;
      return "sent";
    });
    expect(restartedSees).toBe("unknown");
  });

  // Every history of up to three tries, not the ones a bug was once imagined in.
  describe("after a restart is the question it was, whole, and an answer from before the last try is not typed", () => {
    const WHOLE: AskRequest = { ...REQUEST, figure: { mermaid: "graph LR; A-->B", caption: "A, then B" } };
    const FAILED = ["undelivered", "unknown"] as const;
    type Failed = (typeof FAILED)[number];
    const longer = (histories: Failed[][]): Failed[][] => histories.flatMap((history) => FAILED.map((outcome) => [...history, outcome]));
    const once = longer([[]]);
    const twice = longer(once);
    const HISTORIES = [[], ...once, ...twice, ...longer(twice)].flatMap((history) =>
      [false, true].map((restarts) => ({ history, restarts, name: `${history.join(", then ") || "not tried"}${restarts ? ", each on a new server" : ""}` })),
    );
    const inConversation = (file: AskedQuestionsFile) =>
      createAskedQuestions(
        file,
        () => 3,
        () => 7,
      );

    async function tried(history: readonly Failed[], restarts: boolean) {
      const file = disk();
      const first = inConversation(file);
      // Another project's, which none of this may touch.
      await first.ask("s2", { ...WHOLE, decision: "Which colour?" }, 3);
      await first.settle({ session: "s2", id: (await first.of("s2"))?.id ?? "", attempts: 0 }, async () => "undelivered");
      const other = await first.of("s2");
      expect(other).toMatchObject({ decision: "Which colour?", status: "undelivered", attempts: 1 });
      const question = await ask(first, WHOLE, 3);
      expect(question).toEqual({ ...WHOLE, id: expect.any(String), session: "s1", conversation: 3, askedAtMs: 7, status: "open", attempts: 0 });
      const server = () => (restarts ? inConversation(file) : first);
      for (const [attempt, outcome] of history.entries()) await server().settle(seen(question.id, attempt), async () => outcome);
      return { file, asked: server(), question, other };
    }

    type End = (asked: AskedQuestions, now: AskedQuestion) => Promise<unknown>;
    const ENDS: End[] = [
      (asked, now) => asked.settle(seen(now.id, now.attempts), sent),
      (asked, now) => asked.putAway(seen(now.id, now.attempts)),
      (asked) => asked.forget("s1"),
    ];

    async function comesBackAs(onDisk: unknown, expected: AskedQuestion, other: AskedQuestion | null) {
      const restarted = inConversation(disk(onDisk));
      expect(await restarted.all()).toEqual([other, expected]);
      const send = vi.fn(sent);
      for (const old of Array(expected.attempts).keys()) expect(await restarted.settle(seen(expected.id, old), send)).toBe("sending");
      expect(send).not.toHaveBeenCalled();
      expect(await restarted.settle(seen(expected.id, expected.attempts), send)).toBe("sent");
      for (const end of ENDS) {
        const file = disk(onDisk);
        const asked = inConversation(file);
        await end(asked, expected);
        expect(await asked.all()).toEqual([other]);
        expect(await inConversation(file).all()).toEqual([other]);
      }
    }

    it.each(HISTORIES)("$name", async ({ history, restarts }) => {
      const { file, asked, question, other } = await tried(history, restarts);
      const status = history.includes("unknown") ? "unknown" : (history.at(-1) ?? "open");
      const expected: AskedQuestion = { ...question, status, attempts: history.length };
      expect(await asked.all()).toEqual([other, expected]);
      await comesBackAs(file.saved(), expected, other);
    });

    it.each(HISTORIES)("$name, and once more when the server stopped, or whose end could not be saved", async ({ history, restarts }) => {
      const { file, asked, question, other } = await tried(history, restarts);
      const attempts = history.length + 1;
      const [again, meanwhile]: [ReturnType<typeof vi.fn<typeof sent>>, unknown[]] = [vi.fn(sent), []];
      let underWay: unknown;
      // Looked at below: what is thrown in here is taken for a failed send.
      await asked.settle(seen(question.id, history.length), async () => {
        underWay = file.saved();
        meanwhile.push(await asked.all(), await asked.settle(seen(question.id, attempts), again), await asked.putAway(seen(question.id, attempts)));
        file.failNext();
        return "sent";
      });
      const sending = [other, { ...question, status: "sending", attempts }];
      expect(underWay).toEqual(sending);
      expect(meanwhile).toEqual([sending, "sending", "sending"]);
      expect(again).not.toHaveBeenCalled();
      const lost: AskedQuestion = { ...question, status: "unknown", attempts };
      await comesBackAs(underWay, lost, other);
      await comesBackAs(file.saved(), lost, other);
    });
  });

  it("types nothing when that cannot be saved, and leaves the question open", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await ask(asked, REQUEST);
    file.failNext();
    const send = vi.fn(sent);
    expect(await asked.settle(seen(id), send)).toBe("unsaved");
    expect(send).not.toHaveBeenCalled();
    expect((await asked.of("s1"))?.status).toBe("open");
  });

  it("does not offer an answered question again when that could not be saved", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await ask(asked, REQUEST);
    await asked.settle(seen(id), async () => {
      file.failNext();
      return "sent";
    });
    expect(await asked.of("s1")).toBeNull();
    expect((await createAskedQuestions(file).of("s1"))?.status).toBe("unknown");
  });

  it.each([
    ["not delivered", async (): Promise<SendOutcome> => "undelivered", "undelivered"],
    ["thrown out of the send", async (): Promise<SendOutcome> => Promise.reject(new Error("no")), "unknown"],
  ])("keeps the question, answerable again, when the answer was %s", async (_name, send, status) => {
    const asked = createAskedQuestions(disk());
    const { id } = await ask(asked, REQUEST);
    await asked.settle(seen(id), send);
    expect((await asked.of("s1"))?.status).toBe(status);
    expect(await asked.settle(seen(id, 1), sent)).toBe("sent");
  });

  it("types nothing for an answer given before the last one was tried, however slow the disk was", async () => {
    const file = disk();
    const held = deferred();
    const saving = deferred();
    let gate: Promise<null> | null = null;
    const write: AskedQuestionsFile["write"] = async (questions) => {
      if (gate) saving.resolve();
      await gate;
      await file.write(questions);
    };
    const asked = createAskedQuestions({ ...file, write });
    const { id } = await ask(asked, REQUEST);
    const first = asked.settle(seen(id), async () => {
      gate = held.promise;
      return "unknown";
    });
    await saving.promise;
    const send = vi.fn(sent);
    const second = asked.settle(seen(id), send);
    held.resolve();
    expect(await Promise.all([first, second])).toEqual(["unknown", "sending"]);
    expect(send).not.toHaveBeenCalled();
    expect(await asked.settle(seen(id, 1), send)).toBe("sent");
  });

  it("types nothing for a question another has just replaced", async () => {
    const asked = createAskedQuestions(disk());
    const { id } = await ask(asked, REQUEST);
    const send = vi.fn(sent);
    const replaced = ask(asked, REQUEST);
    expect(await asked.settle(seen(id), send)).toBe("gone");
    expect(send).not.toHaveBeenCalled();
    expect((await asked.of("s1"))?.id).toBe((await replaced).id);
  });

  it("still says that an earlier answer may have arrived when a later one did not", async () => {
    const asked = createAskedQuestions(disk());
    const { id } = await ask(asked, REQUEST);
    await asked.settle(seen(id), async () => "unknown");
    expect(await asked.settle(seen(id, 1), async () => "undelivered")).toBe("unknown");
    expect(await asked.of("s1")).toMatchObject({ status: "unknown", attempts: 2 });
  });

  it("drops the question of a session that is closed, for good", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    await ask(asked, REQUEST);
    await asked.forget("s1");
    expect(await asked.of("s1")).toBeNull();
    expect(await createAskedQuestions(file).all()).toEqual([]);
  });

  it.each<SendOutcome>(["sent", "undelivered", "unknown"])("leaves alone the question that took its place while an answer was %s", async (outcome) => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const first = await ask(asked, REQUEST);
    const placed: AskedQuestion[] = [];
    expect(
      await asked.settle(seen(first.id), async () => {
        placed.push(await ask(asked, { ...REQUEST, decision: "Which colour?" }));
        return outcome;
      }),
    ).toBe(outcome);
    expect(placed).toMatchObject([{ decision: "Which colour?", status: "open", attempts: 0 }]);
    expect(await asked.all()).toEqual(placed);
    expect(await createAskedQuestions(file).all()).toEqual(placed);
    expect(await asked.settle(seen(first.id), sent)).toBe("gone");
    expect(await asked.settle(seen(placed[0]?.id ?? ""), sent)).toBe("sent");
  });

  it("does not say a question was asked that could not be saved", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    file.failNext();
    await expect(asked.ask("s1", REQUEST)).rejects.toThrow("disk full");
    expect(await asked.all()).toEqual([]);
  });

  it("puts away the question that was seen, and only as it was seen", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await ask(asked, REQUEST);
    expect(await asked.putAway(seen("other"))).toBe("gone");
    let during: unknown;
    await asked.settle(seen(id), async () => {
      during = await asked.putAway(seen(id, 1));
      return "unknown";
    });
    expect([during, await asked.putAway(seen(id))]).toEqual(["sending", "sending"]);
    file.failNext();
    expect(await asked.putAway(seen(id, 1))).toBe("unsaved");
    expect((await asked.of("s1"))?.status).toBe("unknown");
    expect(await asked.putAway(seen(id, 1))).toBeNull();
    expect(await createAskedQuestions(file).all()).toEqual([]);
  });

  it("knows a question only while the session is in the conversation that asked, and over a restart", async () => {
    const file = disk();
    let conversation: number | undefined;
    const start = () => createAskedQuestions(file, () => conversation);
    const asked = start();
    const send = vi.fn(sent);
    const { id } = await ask(asked, REQUEST);
    conversation = 5;
    for (const one of [asked, start()]) {
      expect([await one.of("s1"), await one.all()]).toEqual([null, []]);
      expect([await one.settle(seen(id), send), await one.putAway(seen(id))]).toEqual(["gone", "gone"]);
    }
    expect(send).not.toHaveBeenCalled();
    conversation = undefined;
    expect((await start().of("s1"))?.id).toBe(id);
    conversation = 5;
    const later = await ask(asked, REQUEST, 5);
    // A call of the conversation left, on its way since.
    expect(await asked.ask("s1", REQUEST, undefined)).toBeNull();
    conversation = 6;
    expect(await asked.sessions()).toEqual(["s1"]);
    conversation = 5;
    expect((await start().all()).map((one) => one.id)).toEqual([later.id]);
  });

  it("writes nothing over questions it could not read, and finds them once it can", async () => {
    const file = disk();
    const { id } = await ask(createAskedQuestions(file), REQUEST);
    let broken = true;
    const read = async (): Promise<unknown> => (broken ? Promise.reject(new Error("busy")) : file.read());
    const asked = createAskedQuestions({ ...file, read });
    await expect(asked.all()).rejects.toThrow("busy");
    await expect(asked.ask("s2", REQUEST)).rejects.toThrow("busy");
    broken = false;
    expect((await asked.all()).map((question) => question.id)).toEqual([id]);
  });

  it("leaves out what is not a question", async () => {
    expect(await createAskedQuestions({ ...disk(), read: async () => [{ session: "s1" }, null, 3] }).all()).toEqual([]);
  });
});
