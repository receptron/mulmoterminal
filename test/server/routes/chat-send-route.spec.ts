// @vitest-environment node
// The chat view's send (#3610). A write into a live terminal the user cannot see, so what matters is
// what is refused: a foreign origin, a malformed request, and above all a session waiting on a
// dialog — a question OR a permission prompt, since a message typed into either picks an option.
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import type { AskQuestionEvent } from "../../../common/askQuestion.js";
import { CHAT_DIALOG_OPEN, CHAT_MAX_CHARS, CHAT_MAY_BE_TYPED, CHAT_TYPED_NOT_SENT, chatInterruptPath } from "../../../common/chatSend.js";
import { mountChatSendRoute, readChatSendRequest } from "../../../server/routes/chat-send-route.js";
import { createTerminalInputSender, InputBlockedError, type SendOptions } from "../../../server/backends/remoteHost/terminalInput.js";
import { PASTE_END, PASTE_START } from "../../../common/bracketedPaste.js";
import { sanitizeTerminalLines } from "../../../common/terminalLines.js";
import { routeCall, jsonPost } from "../../helpers/routeCall";

const SESSION = "0b7d2c1e-1111-4222-8333-944455556666";
const QUESTION = { sessionId: SESSION, toolUseId: "t1", questions: [] } as unknown as AskQuestionEvent;

const openQuestion = vi.fn<(sessionId: string) => Promise<AskQuestionEvent | null>>(async () => null);
const permissionPending = vi.fn<(sessionId: string) => Promise<boolean>>(async () => false);
const atStartupScreen = vi.fn<(sessionId: string) => boolean>(() => false);
const sendChat = vi.fn<(sessionId: string, text: string, options: SendOptions) => Promise<unknown>>(async () => ({ sent: true }));

function mounted(allowOrigin = true, onResponse: (res: express.Response) => void = () => undefined) {
  const app = express();
  app.use((_req, res, next) => {
    onResponse(res);
    next();
  });
  app.use(express.json());
  mountChatSendRoute(app, { openQuestion, permissionPending, atStartupScreen, sendChat, interruptChat, isAllowedOrigin: () => allowOrigin });
  return routeCall(app);
}
const interruptChat = vi.fn<(sessionId: string, isGivenUp: () => boolean) => Promise<boolean>>(async () => true);
const post = (call: ReturnType<typeof mounted>, body: unknown, session = SESSION) =>
  call(`/api/terminal/${session}/chat`, jsonPost(body as Record<string, unknown>));

beforeEach(() => {
  vi.clearAllMocks();
  openQuestion.mockResolvedValue(null);
  permissionPending.mockResolvedValue(false);
  atStartupScreen.mockReturnValue(false);
  sendChat.mockResolvedValue({ sent: true });
  interruptChat.mockResolvedValue(true);
});

describe("a message whose sender hung up", () => {
  const typedAfterHangUp = async (hangUpAt: number): Promise<string[]> => {
    const typed: string[] = [];
    const held: express.Response[] = [];
    let checks = 0;
    const writeToSession = (_id: string, chunk: string): WriteOutcome => (typed.push(chunk), "written");
    const sender = createTerminalInputSender({ writeToSession, submitSequence: () => "\r", sessionAgent: () => "claude" });
    const hangUp = () => held.forEach((res) => res.emit("close"));
    if (hangUpAt === 0) sendChat.mockImplementationOnce((...sent) => (hangUp(), sender(...sent)));
    else sendChat.mockImplementationOnce((...sent) => sender(...sent));
    openQuestion.mockImplementation(async () => {
      checks += 1;
      if (checks === hangUpAt) hangUp();
      return null;
    });
    await post(
      mounted(true, (res) => held.push(res)),
      { text: "hi" },
    ).catch(() => undefined);
    await vi.waitFor(() => expect(sendChat.mock.results).toHaveLength(1));
    await Promise.resolve(sendChat.mock.results[0]?.value).catch(() => undefined);
    return typed;
  };

  it("is not typed any more while it waited its turn", async () => {
    expect(await typedAfterHangUp(0)).toEqual([]);
  });

  it("is not typed when it hangs up while the checks before it are out", async () => {
    expect(await typedAfterHangUp(1)).toEqual([]);
  });

  it("gets its Enter once it is in the box", async () => {
    expect(await typedAfterHangUp(2)).toEqual([expect.stringContaining("hi"), "\r"]);
  });
});

// Stop, typed by the host in the sends' own queue rather than over the browser's socket (#3631).
describe("POST /api/terminal/:sessionId/chat-interrupt", () => {
  const stop = (call: ReturnType<typeof mounted>, session = SESSION) => call(chatInterruptPath(session), jsonPost({}));

  it("has the host interrupt the session", async () => {
    const res = await stop(mounted());
    expect(res.status).toBe(200);
    expect(interruptChat).toHaveBeenCalledExactlyOnceWith(SESSION, expect.any(Function));
  });

  it("tells the queue when the caller has hung up, and not before", async () => {
    const held: express.Response[] = [];
    const seen: boolean[] = [];
    interruptChat.mockImplementation(async (_session, isGivenUp) => {
      seen.push(isGivenUp());
      held.forEach((res) => res.emit("close"));
      seen.push(isGivenUp());
      return false;
    });
    await expect(stop(mounted(true, (res) => held.push(res)))).rejects.toThrow("destroyed");
    expect(seen).toEqual([false, true]);
  });

  it("answers 409 when the session has no live terminal here, so the chat does not show it stopped", async () => {
    interruptChat.mockResolvedValue(false);
    expect((await stop(mounted())).status).toBe(409);
  });

  it("refuses a foreign origin and a malformed session id without typing anything", async () => {
    expect((await stop(mounted(false))).status).toBe(403);
    expect((await stop(mounted(), "not-a-session")).status).toBe(400);
    expect(interruptChat).not.toHaveBeenCalled();
  });
});

describe("POST /api/terminal/:sessionId/chat", () => {
  it("has the host type the message, keeping its line breaks", async () => {
    const res = await post(mounted(), { text: "one\ntwo" });
    expect(res.status).toBe(200);
    expect(sendChat).toHaveBeenCalledTimes(1);
    const [session, text, options] = sendChat.mock.calls[0] ?? [];
    expect([session, text]).toEqual([SESSION, "one\ntwo"]);
    expect(options?.multiline).toBe(true);
  });

  it("answers 409 dialog-open when the sender found the session blocked", async () => {
    sendChat.mockRejectedValue(new InputBlockedError("blocked"));
    const res = await post(mounted(), { text: "yes" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ reason: CHAT_DIALOG_OPEN });
  });

  it("counts a permission prompt as blocked, and a question, and neither as free", async () => {
    await post(mounted(), { text: "yes" });
    const blocked = sendChat.mock.calls[0]?.[2]?.blocked;
    expect(await blocked?.()).toBe(false);
    permissionPending.mockResolvedValue(true);
    expect(await blocked?.()).toBe(true);
    permissionPending.mockResolvedValue(false);
    openQuestion.mockResolvedValue(QUESTION);
    expect(await blocked?.()).toBe(true);
  });

  it("counts an agent the host started and has not heard from as blocked", async () => {
    await post(mounted(), { text: "yes" });
    const blocked = sendChat.mock.calls[0]?.[2]?.blocked;
    atStartupScreen.mockReturnValue(true);
    expect(await blocked?.()).toBe(true);
    atStartupScreen.mockReturnValue(false);
    expect(await blocked?.()).toBe(false);
  });

  it("sees a permission prompt that opens while the question lookup is still out", async () => {
    await post(mounted(), { text: "yes" });
    const blocked = sendChat.mock.calls[0]?.[2]?.blocked;
    // The lookup reads the disk; the hook lands during that wait.
    openQuestion.mockImplementation(async () => {
      permissionPending.mockResolvedValue(true);
      return null;
    });
    expect(await blocked?.()).toBe(true);
  });

  it("answers 409 without the reason when the session has no terminal here", async () => {
    sendChat.mockRejectedValue(new Error("no live terminal"));
    const res = await post(mounted(), { text: "hello" });
    expect(res.status).toBe(409);
    expect(res.body).not.toHaveProperty("reason");
  });

  it("refuses a foreign origin, a bad session id and text with nothing to type, before the sender", async () => {
    expect((await post(mounted(false), { text: "hello" })).status).toBe(403);
    expect((await post(mounted(), { text: "hello" }, "not-a-session")).status).toBe(400);
    expect((await post(mounted(), { text: " \n " })).status).toBe(400);
    expect((await post(mounted(), {})).status).toBe(400);
    expect(sendChat).not.toHaveBeenCalled();
  });
});

// The route and the real sender together, with the permission prompt opening WHILE a lookup is out —
// the wait in which a check made beforehand goes stale. Which write it falls before decides what
// reached the terminal, and the two answers must not be confused.
describe("a permission prompt opening during a lookup, through the real sender", () => {
  function wired() {
    const writes: string[] = [];
    const sender = createTerminalInputSender({ writeToSession: (_id, chunk) => (writes.push(chunk), "written"), scheduleSubmit: (submit) => submit() });
    sendChat.mockImplementation((id, text, options) => sender(id, text, options));
    return writes;
  }
  /** The prompt opens during the Nth lookup (1 = before the paste, 2 = before the Enter). */
  const opensDuringLookup = (nth: number): void => {
    let calls = 0;
    openQuestion.mockImplementation(async () => {
      calls += 1;
      if (calls === nth) permissionPending.mockResolvedValue(true);
      return null;
    });
  };

  it("types nothing when it opens during the first lookup", async () => {
    const writes = wired();
    opensDuringLookup(1);
    const res = await post(mounted(), { text: "yes" });
    expect(writes).toEqual([]);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ reason: CHAT_DIALOG_OPEN });
  });

  it("withholds the Enter when it opens during the second, and says the message is typed", async () => {
    const writes = wired();
    opensDuringLookup(2);
    const res = await post(mounted(), { text: "yes" });
    expect(writes).toEqual([`${PASTE_START}yes${PASTE_END}`]);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ reason: CHAT_TYPED_NOT_SENT });
  });
});

describe("a terminal that goes before the Enter", () => {
  it.each<WriteOutcome[]>([
    ["written", "refused"],
    ["written", "unsure"],
    ["unsure", "written"],
  ])("is told as a message that may have been typed: %s, %s", async (...answers) => {
    const sender = createTerminalInputSender({ writeToSession: () => answers.shift() ?? "refused", scheduleSubmit: (submit) => submit() });
    sendChat.mockImplementation(sender);
    const res = await post(mounted(), { text: "yes" });
    expect([res.status, res.body]).toEqual([409, { error: expect.stringContaining("may be in its input box"), reason: CHAT_MAY_BE_TYPED }]);
  });
  it("is told as a plain failure when it was gone before anything was typed", async () => {
    sendChat.mockImplementation(createTerminalInputSender({ writeToSession: () => "refused", scheduleSubmit: (submit) => submit() }));
    expect((await post(mounted(), { text: "yes" })).body).not.toHaveProperty("reason");
  });
});

describe("readChatSendRequest", () => {
  it("takes a message up to the limit and refuses one past it", () => {
    expect(readChatSendRequest(SESSION, { text: "a".repeat(CHAT_MAX_CHARS) }).ok).toBe(true);
    expect(readChatSendRequest(SESSION, { text: "a".repeat(CHAT_MAX_CHARS + 1) })).toMatchObject({ ok: false, status: 413 });
  });
});

describe("a multi-line send", () => {
  it("keeps the breaks between lines and nothing that could end the paste", () => {
    expect(sanitizeTerminalLines(`one${String.fromCharCode(27)}[201~\r\n\ntwo\n`)).toBe("one[201~\n\ntwo");
  });

  it("leaves indentation and repeated spaces exactly as typed", () => {
    const code = 'if ready:\n    run("a  b")\n\tdone';
    expect(sanitizeTerminalLines(code)).toBe(code);
  });

  it("is empty when nothing printable was typed", () => {
    expect(sanitizeTerminalLines(` \n\t\n${String.fromCharCode(3)}`)).toBe("");
  });

  it("waits its turn behind another sender that shares the session's queue", async () => {
    const writes: string[] = [];
    const pending: (() => void)[] = [];
    const chains = new Map<string, Promise<void>>();
    const deps = {
      chains,
      writeToSession: (_id: string, chunk: string): WriteOutcome => (writes.push(chunk), "written"),
      scheduleSubmit: (submit: () => void) => pending.push(submit),
    };
    const board = createTerminalInputSender(deps);
    const chat = createTerminalInputSender(deps);
    const first = board(SESSION, "from the board");
    const second = chat(SESSION, "from the chat", { multiline: true });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    // The chat's paste has not gone out: the board's Enter is still owed.
    expect(writes).toEqual([`${PASTE_START}from the board${PASTE_END}`]);
    pending[0]?.();
    await first;
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1]?.();
    await second;
    expect(writes).toEqual([`${PASTE_START}from the board${PASTE_END}`, "\r", `${PASTE_START}from the chat${PASTE_END}`, "\r"]);
  });

  it("is typed as ONE paste, and not at all while the session is blocked", async () => {
    const writes: string[] = [];
    let blocked = false;
    const sender = createTerminalInputSender({ writeToSession: (_id, chunk) => (writes.push(chunk), "written"), scheduleSubmit: (submit) => submit() });
    await sender(SESSION, "one\ntwo", { multiline: true, blocked: async () => blocked });
    expect(writes).toEqual([`${PASTE_START}one\ntwo${PASTE_END}`, "\r"]);
    blocked = true;
    await expect(sender(SESSION, "three", { multiline: true, blocked: async () => blocked })).rejects.toBeInstanceOf(InputBlockedError);
    expect(writes).toHaveLength(2);
  });
});
