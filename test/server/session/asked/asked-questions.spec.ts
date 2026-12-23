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

function disk(): AskedQuestionsFile & { saved: () => unknown; failNext: () => void } {
  let content = "null";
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

  describe("after a restart is the question it was, whole, and an answer from a page that has not seen the last one try is not typed", () => {
    const WHOLE: AskRequest = { ...REQUEST, figure: { mermaid: "graph LR; A-->B", caption: "A, then B" } };
    const inConversation = (file: AskedQuestionsFile) => createAskedQuestions(file, () => 3);
    const unknown = async (): Promise<SendOutcome> => "unknown";
    const undelivered = async (): Promise<SendOutcome> => "undelivered";
    it.each<[string, SendOutcome[], number]>([
      ["one not delivered", ["undelivered"], 1],
      ["one that may have arrived", ["unknown"], 1],
      ["one that may have, and one that did not", ["unknown", "undelivered"], 2],
    ])("with %s", async (_what, outcomes, attempts) => {
      const file = disk();
      const asked = inConversation(file);
      const { id } = await ask(asked, WHOLE, 3);
      for (const [attempt, outcome] of outcomes.entries()) await asked.settle(seen(id, attempt), outcome === "unknown" ? unknown : undelivered);
      await stillWhole(file, await asked.of("s1"), attempts);
    });
    it("with one under way when the server stopped, or whose end could not be saved", async () => {
      const file = disk();
      const asked = inConversation(file);
      const question = await ask(asked, WHOLE, 3);
      let underWay: unknown;
      // Looked at below: what is thrown in here is taken for a failed send.
      await asked.settle(seen(question.id), async () => {
        underWay = file.saved();
        file.failNext();
        return "sent";
      });
      const lost = { ...question, status: "unknown" as const, attempts: 1 };
      await stillWhole({ ...file, read: async () => underWay }, lost, 1);
      await stillWhole(file, lost, 1);
    });

    async function stillWhole(file: AskedQuestionsFile, question: AskedQuestion | null, attempts: number) {
      const onDisk = await file.read();
      const restarted = inConversation({ ...file, read: async () => onDisk, write: async () => undefined });
      expect(question).toMatchObject({ ...WHOLE, conversation: 3, attempts });
      expect(await restarted.of("s1")).toEqual(question);
      const send = vi.fn(sent);
      expect(await restarted.settle(seen(question?.id ?? "", attempts - 1), send)).toBe("sending");
      expect(send).not.toHaveBeenCalled();
      expect(await restarted.settle(seen(question?.id ?? "", attempts), send)).toBe("sent");
    }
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

  it("puts a new question in the place of the session's last, which an answer to the old one leaves alone", async () => {
    const asked = createAskedQuestions(disk());
    const first = await ask(asked, REQUEST);
    let second = "";
    await asked.settle(seen(first.id), async () => {
      second = (await ask(asked, { ...REQUEST, decision: "Which colour?" })).id;
      return "sent";
    });
    expect((await asked.of("s1"))?.id).toBe(second);
    expect(await asked.settle(seen(first.id), sent)).toBe("gone");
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
