// @vitest-environment node
// One owner for a question and its answer (#4229): an answer goes once, and a stop in the middle is not forgotten.
import { describe, expect, it, vi } from "vitest";
import type { AskRequest } from "../../../../common/askUser";
import { createAskedQuestions, type SendOutcome } from "../../../../server/session/asked/asked-questions";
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
const sent = async (): Promise<SendOutcome> => "sent";

describe("the questions put to the user", () => {
  it("keeps one over a restart, and drops it once its answer has gone", async () => {
    const file = disk();
    const { id } = await createAskedQuestions(file, undefined, () => 7).ask("s1", REQUEST);
    const restarted = createAskedQuestions(file);
    expect(await restarted.all()).toEqual([{ ...REQUEST, id, session: "s1", askedAtMs: 7, status: "open" }]);
    expect(await restarted.settle("s1", id, sent)).toBe("sent");
    expect(await createAskedQuestions(file).all()).toEqual([]);
  });

  it("sends an answer once, whichever of two comes first", async () => {
    const asked = createAskedQuestions(disk());
    const { id } = await asked.ask("s1", REQUEST);
    const send = vi.fn(sent);
    expect((await Promise.all([asked.settle("s1", id, send), asked.settle("s1", id, send)])).sort()).toEqual(["sending", "sent"]);
    expect(await asked.settle("s1", id, send)).toBe("gone");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("has the send on disk before a key is typed, and reads a stop in the middle as unknown", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await asked.ask("s1", REQUEST);
    let restartedSees: unknown;
    await asked.settle("s1", id, async () => {
      restartedSees = (await createAskedQuestions(file).of("s1"))?.status;
      return "sent";
    });
    expect(restartedSees).toBe("unknown");
  });

  it("types nothing when that cannot be saved, and leaves the question open", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await asked.ask("s1", REQUEST);
    file.failNext();
    const send = vi.fn(sent);
    expect(await asked.settle("s1", id, send)).toBe("unsaved");
    expect(send).not.toHaveBeenCalled();
    expect((await asked.of("s1"))?.status).toBe("open");
  });

  it("does not offer an answered question again when that could not be saved", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    const { id } = await asked.ask("s1", REQUEST);
    await asked.settle("s1", id, async () => {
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
    const { id } = await asked.ask("s1", REQUEST);
    await asked.settle("s1", id, send);
    expect((await asked.of("s1"))?.status).toBe(status);
    expect(await asked.settle("s1", id, sent)).toBe("sent");
  });

  it("puts a new question in the place of the session's last, which an answer to the old one leaves alone", async () => {
    const asked = createAskedQuestions(disk());
    const first = await asked.ask("s1", REQUEST);
    let second = "";
    await asked.settle("s1", first.id, async () => {
      second = (await asked.ask("s1", { ...REQUEST, decision: "Which colour?" })).id;
      return "sent";
    });
    expect((await asked.of("s1"))?.id).toBe(second);
    expect(await asked.settle("s1", first.id, sent)).toBe("gone");
  });

  it("does not say a question was asked that could not be saved", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    file.failNext();
    await expect(asked.ask("s1", REQUEST)).rejects.toThrow("disk full");
    expect(await asked.all()).toEqual([]);
  });

  it("does not bring back the question of a session closed since", async () => {
    const file = disk();
    const asked = createAskedQuestions(file);
    await asked.ask("s1", REQUEST);
    await asked.ask("s2", REQUEST);
    expect((await createAskedQuestions(file, (session) => session === "s1").all()).map(({ session }) => session)).toEqual(["s2"]);
  });

  it("starts with none when what was saved cannot be read, and leaves out what is not a question", async () => {
    const broken = { ...disk(), read: async () => Promise.reject(new Error("bad json")) };
    expect(await createAskedQuestions(broken).all()).toEqual([]);
    const odd = { ...disk(), read: async () => [{ session: "s1" }, null, 3] };
    expect(await createAskedQuestions(odd).all()).toEqual([]);
  });
});
