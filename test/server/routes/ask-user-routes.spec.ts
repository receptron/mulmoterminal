// @vitest-environment node
// From the agent's call to the line typed back to it (#4229), over the real routes and the real owner of the state.
import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { InputBlockedError } from "../../../server/backends/remoteHost/terminalInput";
import { mountAskAnswerRoutes, mountAskUserTool } from "../../../server/routes/ask-user-routes";
import { createAskedQuestions, type AskedQuestions } from "../../../server/session/asked/asked-questions";
import { typingInto, type TypeAnswerDeps } from "../../../server/session/asked/type-answer";
import { jsonPost, routeCall } from "../../helpers/routeCall";

const S = "11111111-2222-4333-8444-555555555555";
const HEADER = { "x-mulmoterminal-session": S };
const ARGS = {
  decision: "Which side?",
  background: "The button is new.",
  options: [
    { label: "Left", consequence: "Near the title" },
    { label: "Right", consequence: "Near the end" },
  ],
  recommended: "Left",
  reason: "It is read first",
};

let asked: AskedQuestions;
let call: ReturnType<typeof routeCall>;
let published: unknown[];
let live: boolean;
let terminal: object;
let originOk: boolean;
let saves: boolean;
let shell: boolean;
let conversation: number | undefined;
let meanwhile: () => void;
const sendChat = vi.fn<TypeAnswerDeps["sendChat"]>();

beforeEach(() => {
  published = [];
  terminal = {};
  [live, originOk, saves, shell] = [true, true, true, false];
  [conversation, meanwhile] = [undefined, () => undefined];
  sendChat.mockReset().mockResolvedValue(undefined);
  const write = async () => {
    if (!saves) throw new Error("disk full");
  };
  asked = createAskedQuestions({ read: async () => null, write }, () => conversation);
  const app = express();
  app.use(express.json());
  const deps = {
    asked,
    conversationOf: () => conversation,
    takesAnswers: async () => {
      meanwhile();
      return !shell;
    },
    typingInto: (session: string) =>
      typingInto(
        {
          sendChat,
          blocked: async () => false,
          writes: () => 0,
          conversation: () => 0,
          written: async () => undefined,
          recipient: () => (live ? terminal : null),
        },
        session,
      ),
    publish: (channel: string, data: unknown) => published.push([channel, data]),
    isAllowedOrigin: () => originOk,
  };
  mountAskUserTool(app, deps);
  mountAskAnswerRoutes(app, deps);
  call = routeCall(app);
});

const ask = async (): Promise<string> => {
  await call("/api/plugin/askUser", jsonPost(ARGS, HEADER));
  return (await asked.of(S))?.id ?? "";
};
const answer = (body: object) => call(`/api/asked/${S}/answer`, jsonPost({ attempts: 0, ...body }));
const putAway = (id: string, attempts = 0) => call(`/api/asked/${S}/dismiss`, jsonPost({ id, attempts }));

describe("asking", () => {
  it("keeps the question for the session that called, tells the screens, and tells the agent to stop", async () => {
    const res = await call("/api/plugin/askUser", jsonPost(ARGS, HEADER));
    expect(res.body.message).toContain("Finish your turn");
    expect(await asked.of(S)).toMatchObject({ decision: "Which side?", recommended: 0, status: "open" });
    expect(published).toEqual([["asked", { session: S }]]);
  });
  it("asks nothing for a conversation that the terminal left while it was looked at", async () => {
    meanwhile = () => (conversation = 5);
    expect((await call("/api/plugin/askUser", jsonPost(ARGS, HEADER))).body.message).toContain("has not been asked");
    expect(published).toEqual([]);
    expect(await asked.all()).toEqual([]);
    conversation = undefined;
    expect(await asked.all()).toEqual([]);
  });
  it("says what is wrong instead, and asks nothing: the arguments, no session, a shell, no disk", async () => {
    expect((await call("/api/plugin/askUser", jsonPost({ ...ARGS, reason: "" }, HEADER))).body.message).toContain("`reason`");
    expect((await call("/api/plugin/askUser", jsonPost(ARGS))).body.message).toContain("only from a MulmoTerminal terminal");
    shell = true;
    expect((await call("/api/plugin/askUser", jsonPost(ARGS, HEADER))).body.message).toContain("cannot be used here");
    [shell, saves] = [false, false];
    expect((await call("/api/plugin/askUser", jsonPost(ARGS, HEADER))).body.message).toContain("has not been asked");
    expect(await asked.all()).toEqual([]);
    expect(published).toEqual([]);
  });
});

describe("answering", () => {
  it.each([
    [{ option: 0 }, 'My answer to "Which side?": Left'],
    [{ option: 1 }, 'My answer to "Which side?": Right'],
    [{ words: "The middle" }, 'My answer to "Which side?", in my own words: The middle'],
  ])("types %o into the session, once", async (picked, line) => {
    const id = await ask();
    expect((await answer({ id, ...picked })).status).toBe(200);
    expect((await answer({ id, ...picked })).body).toEqual({ reason: "gone" });
    expect(sendChat.mock.calls.map(([session, text]) => [session, text])).toEqual([[S, line]]);
  });
  // No two values are the same in any of them, so none can stand in for another.
  it.each([2, 3, 4, 5, 6])("of %i options keeps every text as it was put, and types the one picked", async (count) => {
    for (const picked of Array(count).keys()) {
      const name = `${count}-${picked}`;
      const paragraphs = (what: string) => `${what} ${name}\n\n  - indented "quoted" <b>`;
      const options = Array.from({ length: count }, (_, i) => ({ label: `Choice ${name} no. ${i}`, consequence: paragraphs(`Leads to ${i}`) }));
      const recommended = (picked + 1) % count;
      const put = {
        decision: `Which of ${name}?`,
        background: paragraphs("Because"),
        reason: paragraphs("Best"),
        figure: { mermaid: paragraphs("graph"), caption: paragraphs("Shows") },
      };
      await call("/api/plugin/askUser", jsonPost({ ...put, options, recommended: options[recommended]?.label }, HEADER));
      const question = await asked.of(S);
      expect(question).toMatchObject({ ...put, options, recommended });
      expect((await answer({ id: question?.id, option: picked })).status).toBe(200);
      expect(sendChat.mock.lastCall?.slice(0, 2)).toEqual([S, `My answer to "${put.decision}": ${options[picked]?.label}`]);
    }
  });
  it("types the user's own words as they wrote them", async () => {
    const words = 'First line\n\n  - second, "indented"\n\tthird: é 日本';
    await answer({ id: await ask(), words });
    expect(sendChat.mock.lastCall?.[1]).toBe(`My answer to "Which side?", in my own words: ${words}`);
  });
  it("tells the screens when a question has been answered, and when it is put away", async () => {
    const answered = await ask();
    published = [];
    await answer({ id: answered, option: 0 });
    expect(published).toEqual([["asked", { session: S }]]);
    const putDown = await ask();
    published = [];
    await putAway(putDown);
    expect(published).toEqual([["asked", { session: S }]]);
  });
  it("puts a question away, terminal or not, and types nothing: that would submit what is in the input box", async () => {
    for (const attached of [true, false]) {
      const id = await ask();
      live = attached;
      expect((await putAway(id)).status).toBe(200);
      expect(await asked.of(S)).toBeNull();
    }
    expect(sendChat).not.toHaveBeenCalled();
  });
  it("says so when a question cannot be put away, and leaves it as it was", async () => {
    const id = await ask();
    saves = false;
    expect((await putAway(id)).body).toEqual({ reason: "unsaved" });
    expect(await asked.of(S)).toMatchObject({ id, status: "open", attempts: 0 });
  });
  it("refuses what was decided before the user could see that an answer may have arrived, and takes what was decided after", async () => {
    const id = await ask();
    sendChat.mockRejectedValueOnce(new InputBlockedError("no", true));
    expect((await answer({ id, option: 0 })).body).toEqual({ reason: "unknown" });
    expect((await answer({ id, option: 0 })).body).toEqual({ reason: "sending" });
    expect((await putAway(id)).body).toEqual({ reason: "sending" });
    expect(await asked.of(S)).toMatchObject({ id, status: "unknown", attempts: 1 });
    expect(sendChat).toHaveBeenCalledTimes(1);
    expect((await answer({ id, option: 0, attempts: 1 })).status).toBe(200);
    expect(sendChat).toHaveBeenCalledTimes(2);
  });
  it("puts away a question whose answer may have arrived, once its user has seen that", async () => {
    const id = await ask();
    sendChat.mockRejectedValueOnce(new InputBlockedError("no", true));
    await answer({ id, option: 0 });
    expect((await putAway(id, 1)).status).toBe(200);
    expect(await asked.of(S)).toBeNull();
    expect(sendChat).toHaveBeenCalledTimes(1);
  });
  it("types nothing over the answer to a question that another has replaced, once that one is put away", async () => {
    const id = await ask();
    sendChat.mockRejectedValueOnce(new InputBlockedError("no", true));
    await answer({ id, option: 0 });
    expect((await putAway(await ask())).status).toBe(200);
    expect(sendChat).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["no terminal is attached", () => (live = false), "undelivered"],
    ["a dialog is open", () => sendChat.mockRejectedValue(new InputBlockedError("no", false)), "undelivered"],
    ["a dialog opened once it was pasted", () => sendChat.mockRejectedValue(new InputBlockedError("no", true)), "unknown"],
    ["the send broke", () => sendChat.mockRejectedValue(new Error("gone")), "unknown"],
  ])("keeps the question and says how it stands when %s", async (_name, arrange, reason) => {
    const id = await ask();
    arrange();
    const res = await answer({ id, option: 0 });
    expect([res.status, res.body]).toEqual([409, { reason }]);
    expect((await asked.of(S))?.status).toBe(reason);
  });
  it("keeps the line breaks of the answer, and stops when another terminal takes the place of the agent's", async () => {
    const id = await ask();
    await answer({ id, option: 0 });
    const options = sendChat.mock.calls[0]?.[2];
    expect(options?.multiline).toBe(true);
    const during: (boolean | undefined)[] = [];
    sendChat.mockImplementation(async (_session, _text, { blocked }) => {
      during.push(await blocked?.());
      terminal = {};
      during.push(await blocked?.());
    });
    await answer({ id: await ask(), option: 0 });
    expect(during).toEqual([false, true]);
  });
  it("holds an answer to the terminal attached when it was given, whatever is attached once it is saved", async () => {
    const id = await ask();
    const read = asked.of;
    vi.spyOn(asked, "of").mockImplementationOnce(async (session) => {
      const question = await read(session);
      terminal = {};
      return question;
    });
    const held: (boolean | undefined)[] = [];
    sendChat.mockImplementation(async (_session, _text, { blocked }) => {
      held.push(await blocked?.());
    });
    await answer({ id, option: 0 });
    expect(held).toEqual([true]);
  });
  it("says it was not sent when the questions cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(asked, "of").mockRejectedValue(new Error("busy"));
    expect((await answer({ id: "q", option: 0 })).body).toEqual({ reason: "unsaved" });
  });
  it("types nothing for another question's id, no choice, another site, or a session that is none", async () => {
    const id = await ask();
    expect((await answer({ id: "other", option: 0 })).status).toBe(409);
    expect((await answer({ id })).status).toBe(400);
    expect((await answer({ id: 7, option: 0 })).status).toBe(400);
    expect((await call("/api/asked/nope/answer", jsonPost({ id, attempts: 0, option: 0 }))).status).toBe(400);
    expect((await answer({ id, option: 0, attempts: undefined })).status).toBe(400);
    originOk = false;
    expect((await answer({ id, option: 0 })).status).toBe(403);
    expect((await putAway(id)).status).toBe(403);
    expect(sendChat).not.toHaveBeenCalled();
  });
});
