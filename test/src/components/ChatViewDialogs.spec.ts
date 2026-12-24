import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { asking, turn, page, answers, stubFetch, isAnswerUrl, mountChat, restoreChatMocks, useChatClock } from "./chatViewHarness";

// The chat view when the session is waiting on something: a question it can show as buttons, a
// dialog only the terminal can show, or Claude Code's idle nudge, which reads the same and asks
// nothing. A message typed into a dialog picks an option, so most of this is about what is NOT sent.

beforeEach(useChatClock);
afterEach(restoreChatMocks);

describe("ChatView, waiting on a dialog", () => {
  it("draws the conversation: what was asked, what was answered, tools folded", async () => {
    stubFetch(() =>
      page([
        turn(
          { kind: "user", text: "ask" },
          { kind: "tool", text: "Read", call: true },
          { kind: "tool", text: "file body" },
          { kind: "assistant", text: "answer" },
        ),
      ]),
    );
    const w = mountChat();
    await flushPromises();
    expect(w.get('[data-testid="chat-user"]').text()).toBe("ask");
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("answer");
    expect(w.get('[data-testid="chat-tool-toggle"]').text()).toContain("Read");
    expect(w.text()).not.toContain("file body");
    await w.get('[data-testid="chat-tool-toggle"]').trigger("click");
    expect(w.text()).toContain("file body");
    w.unmount();
  });

  it("draws two messages said in a row as two lines, not one run-together string", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "fix it" }, { kind: "user", text: "also check Windows" }, { kind: "assistant", text: "done" })]));
    const w = mountChat();
    await flushPromises();
    // Each its own paragraph in the one bubble: inline text nodes would read "fix italso check Windows".
    expect(w.findAll('[data-testid="chat-user"] > p').map((row) => row.text())).toEqual(["fix it", "also check Windows"]);
    w.unmount();
  });

  it("keeps the draft and blocks, without calling it a failure, when the host refuses for a dialog", async () => {
    // The status still reads working: the host is the one that knows a permission prompt is up.
    stubFetch(() => page([]), null);
    const send = vi.fn(async () => "dialog" as const);
    const w = mountChat({ status: "working", send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("yes");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("yes");
    expect((input.element as HTMLTextAreaElement).value).toBe("yes");
    expect(w.find('[data-testid="chat-send-failed"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-pending"]').exists()).toBe(false);
    // And it does not try again while blocked.
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it("offers the terminal when the session is blocked on something it cannot draw", async () => {
    stubFetch(() => page([]), null);
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="chat-blocked-terminal-btn"]').trigger("click");
    expect(w.emitted("terminal")).toHaveLength(1);
    w.unmount();
  });

  it("sends nothing while the session waits on a dialog, and keeps the draft", async () => {
    stubFetch(() => page([]), null);
    const send = vi.fn(async () => "sent" as const);
    const w = mountChat({ status: "blocked", send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("yes");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    await flushPromises();
    expect(send).not.toHaveBeenCalled();
    expect((input.element as HTMLTextAreaElement).value).toBe("yes");
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    await w.setProps({ status: "working" });
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("yes");
    w.unmount();
  });

  it("keeps the message box open for an idle nudge, which reads blocked and asks nothing", async () => {
    const fetched = vi.fn((url: string) =>
      Promise.resolve(String(url).includes("/api/question/") ? answers({ question: null, dialogPending: false, idleNudge: true }) : answers(page([]))),
    );
    vi.stubGlobal("fetch", fetched);
    const send = vi.fn(async () => "sent" as const);
    const w = mountChat({ status: "blocked", send });
    await flushPromises();
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(false);
    // And it is not polled: nothing is running.
    const before = fetched.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetched.mock.calls).toHaveLength(before);
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("hello");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("hello");
    w.unmount();
  });

  it("follows a turn sent during an idle nudge, and finds the dialog it opens, though the status never moves", async () => {
    let dialogPending = false;
    let turns: unknown[] = [];
    const fetched = vi.fn((url: string) =>
      Promise.resolve(String(url).includes("/api/question/") ? answers({ question: null, dialogPending, idleNudge: !dialogPending }) : answers(page(turns))),
    );
    vi.stubGlobal("fetch", fetched);
    const w = mountChat({ status: "blocked" }); // an interrupted turn, then the nudge: blocked, and staying so
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("next");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    // Long after the reads owed for the send, the reply still arrives.
    await vi.advanceTimersByTimeAsync(20_000);
    turns = [turn({ kind: "user", text: "next" }, { kind: "assistant", text: "late reply" })];
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("late reply");
    // The turn opens a permission prompt: the chat stops taking messages.
    dialogPending = true;
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    w.unmount();
  });

  it("sends nothing until the host has said whether a dialog is open, whatever the status reads", async () => {
    const lookup: { answer?: (payload: unknown) => void } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/api/question/")
          ? new Promise((resolve) => (lookup.answer = (payload) => resolve(answers(payload))))
          : Promise.resolve(answers(page([]))),
      ),
    );
    const send = vi.fn(async () => "sent" as const);
    const w = mountChat({ status: "working", send }); // the status is behind: a dialog opened while the terminal was viewed
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("yes");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).not.toHaveBeenCalled();
    expect(w.find('[data-testid="chat-entry-check"]').exists()).toBe(true);
    lookup.answer?.({ question: null, dialogPending: true });
    await flushPromises();
    // The host says a dialog is pending: blocked, though the status still reads working.
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).not.toHaveBeenCalled();
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    w.unmount();
  });

  it("stays paused when the host does not say whether a dialog is pending", async () => {
    stubFetch(() => page([]), null); // an older host: no dialogPending in the answer
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    w.unmount();
  });

  it("shows an AskUserQuestion as buttons when the host can describe it", async () => {
    const question = {
      sessionId: "s1",
      toolUseId: "t1",
      questions: [{ question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }],
    };
    stubFetch(() => page([]), question);
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    expect(w.findAll('[data-testid="question-option"]').map((option) => option.text())).toEqual(["A", "B"]);
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    w.unmount();
  });

  it("goes on saying why an answer was refused, for as long as the host offers that question", async () => {
    const question = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] };
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (isAnswerUrl(url)) return Promise.resolve(new Response(JSON.stringify({ ok: false, reason: "unwritable" }), { status: 409 }));
        return Promise.resolve(answers(String(url).includes("/api/question/") ? { question, dialogPending: true } : page([])));
      }),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-option"]').trigger("click");
    await flushPromises();
    await vi.advanceTimersByTimeAsync(20_000);
    await flushPromises();
    expect(w.get('[data-testid="question-failure"]').text()).toContain("Answer in the terminal");
    w.unmount();
  });

  it("does not put the buttons back for an answer that failed after the session moved on", async () => {
    const question = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] };
    const held: { fail?: () => void } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (isAnswerUrl(url)) return new Promise((resolve) => (held.fail = () => resolve({ ok: false, json: () => Promise.resolve({ reason: "partial" }) })));
        return Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(page([])));
      }),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-option"]').trigger("click");
    await w.setProps({ status: "working" });
    // The answer is really out and really held: without this the test passes on a mock that never matched.
    expect(held.fail).toBeTypeOf("function");
    held.fail?.();
    await flushPromises();
    expect(w.find('[data-testid="question-option"]').exists()).toBe(false);
    expect(w.find('[data-testid="question-failure"]').exists()).toBe(false);
    w.unmount();
  });

  it("drops a slow old read that answers after a newer one was applied", async () => {
    const waiting: ((payload: unknown) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/api/question/")
          ? Promise.resolve(answers({ question: null }))
          : new Promise((resolve) => waiting.push((payload) => resolve(answers(payload)))),
      ),
    );
    const w = mountChat({ status: "working" });
    await vi.advanceTimersByTimeAsync(1600); // a second read, while the first is still out
    expect(waiting).toHaveLength(2);
    waiting[1]?.(page([turn({ kind: "user", text: "new" })]));
    await flushPromises();
    waiting[0]?.(page([turn({ kind: "user", text: "old" })]));
    await flushPromises();
    expect(w.get('[data-testid="chat-user"]').text()).toBe("new");
    w.unmount();
  });

  it("shows the question on a connection slower than the poll", async () => {
    const question = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] };
    const SLOW_MS = 2000; // longer than the 1.5 s between polls
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/api/question/")
          ? new Promise((resolve) => setTimeout(() => resolve(answers({ question })), SLOW_MS))
          : Promise.resolve(answers(page([]))),
      ),
    );
    const w = mountChat({ status: "blocked" });
    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    expect(w.findAll('[data-testid="question-option"]')).toHaveLength(2);
    w.unmount();
  });

  it("does not put a question back once the session has stopped waiting", async () => {
    const lookup: { answer?: (payload: unknown) => void } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/api/question/")
          ? new Promise((resolve) => (lookup.answer = (payload) => resolve(answers(payload))))
          : Promise.resolve(answers(page([]))),
      ),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.setProps({ status: "working" });
    lookup.answer?.({ question: { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }] }] } });
    await flushPromises();
    expect(w.find('[data-testid="question-option"]').exists()).toBe(false);
    w.unmount();
  });

  it("does not send the user to the terminal in the moment after an answer, and does if the session stays stuck", async () => {
    const asked = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }] }] };
    let open: unknown = asked;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (isAnswerUrl(url)) {
          open = null; // answered: the host stops reporting the dialog
          return Promise.resolve(answers({ ok: true }));
        }
        return Promise.resolve(String(url).includes("/api/question/") ? answers({ question: open }) : answers(page([])));
      }),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-option"]').trigger("click");
    await flushPromises();
    // Still "blocked" — the hook that says otherwise has not arrived — and nothing is being asked.
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(6000);
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(true);
    w.unmount();
  });

  it("does not let a late failure for one question disable the next one", async () => {
    let current = asking("t1", "first");
    const held: { fail?: () => void } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (isAnswerUrl(url)) return new Promise((resolve) => (held.fail = () => resolve({ ok: false, json: () => Promise.resolve({ reason: "partial" }) })));
        return Promise.resolve(String(url).includes("/api/question/") ? answers({ question: current }) : answers(page([])));
      }),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-option"]').trigger("click");
    await w.setProps({ status: "working" });
    current = asking("t2", "second");
    await w.setProps({ status: "blocked" });
    await flushPromises();
    expect(held.fail).toBeTypeOf("function");
    held.fail?.();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(w.findAll('[data-testid="question-option"]').map((option) => option.text())).toEqual(["second"]);
    expect(w.find('[data-testid="question-failure"]').exists()).toBe(false);
    w.unmount();
  });

  it("takes one answer at a time", async () => {
    const question = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }] }] };
    const fetched = vi.fn((url: string) => {
      if (isAnswerUrl(url)) return new Promise(() => undefined); // out, and staying out
      return Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(page([])));
    });
    vi.stubGlobal("fetch", fetched);
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-other"]').setValue("my own words");
    await w.get('[data-testid="question-other-btn"]').trigger("click");
    await w.get('[data-testid="question-other-btn"]').trigger("click");
    expect(fetched.mock.calls.filter(([url]) => isAnswerUrl(url))).toHaveLength(1);
    w.unmount();
  });

  it("does not offer an answered question again while the host still reports it open", async () => {
    const question = { sessionId: "s1", toolUseId: "t1", questions: [{ question: "Which?", multiSelect: false, options: [{ label: "A" }] }] };
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (isAnswerUrl(url)) return Promise.resolve(answers({ ok: true }));
        // The host keeps reporting the dialog: the agent has not closed it yet.
        return Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(page([])));
      }),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    await w.get('[data-testid="question-option"]').trigger("click");
    await flushPromises();
    await vi.advanceTimersByTimeAsync(12_000); // past the settle window, polled several times
    await flushPromises();
    expect(w.find('[data-testid="question-option"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    w.unmount();
  });

  it("does not say the prompt is only in the terminal before the lookup has answered", async () => {
    const lookup: { answer?: (payload: unknown) => void } = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        String(url).includes("/api/question/")
          ? new Promise((resolve) => (lookup.answer = (payload) => resolve(answers(payload))))
          : Promise.resolve(answers(page([]))),
      ),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-checking"]').exists()).toBe(true);
    lookup.answer?.({ question: null });
    await flushPromises();
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(true);
    w.unmount();
  });

  it("does not offer a message again once it is in the terminal's box, and says where to finish it", async () => {
    stubFetch(() => page([]), null);
    const send = vi.fn(async () => "typed" as const);
    const w = mountChat({ status: "working", send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("go ahead");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    // Typed, not submitted: keeping the draft would have it typed a second time on top of itself.
    expect((input.element as HTMLTextAreaElement).value).toBe("");
    expect(w.find('[data-testid="chat-pending"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-send-failed"]').exists()).toBe(false);
    await w.get('[data-testid="chat-typed-terminal-btn"]').trigger("click");
    expect(w.emitted("terminal")).toHaveLength(1);
    w.unmount();
  });

  it.each(["failed", "lost"] as const)("no longer says that a send was %s while the next one is out, nor in another session", async (outcome) => {
    stubFetch(() => page([]), null);
    const send = vi.fn(async (): Promise<"failed" | "lost"> => outcome);
    const w = mountChat({ status: "working", send });
    const isShown = () => w.find(`[data-testid="chat-send-${outcome}"]`).exists();
    const press = async () => {
      await w.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
      await flushPromises();
    };
    await flushPromises();
    await w.get('[data-testid="chat-input"]').setValue("go ahead");
    await press();
    expect(isShown()).toBe(true);
    send.mockImplementationOnce(() => new Promise<never>(() => undefined));
    await press();
    expect([send.mock.calls.length, isShown()]).toEqual([2, false]);
    w.unmount();
    const other = mountChat({ status: "working", send });
    await flushPromises();
    await other.get('[data-testid="chat-input"]').setValue("go ahead");
    await other.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(other.find(`[data-testid="chat-send-${outcome}"]`).exists()).toBe(true);
    await other.setProps({ sessionId: "s2" });
    await flushPromises();
    expect(other.find(`[data-testid="chat-send-${outcome}"]`).exists()).toBe(false);
    other.unmount();
  });

  it("keeps the message, and says it may be in the terminal too, when the terminal went before its Enter", async () => {
    stubFetch(() => page([]), null);
    const w = mountChat({ status: "working", send: vi.fn(async () => "lost" as const) });
    await flushPromises();
    const input = w.get<HTMLTextAreaElement>('[data-testid="chat-input"]');
    await input.setValue("go ahead");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(input.element.value).toBe("go ahead");
    expect(w.get('[data-testid="chat-send-lost"]').text()).toMatch(/may have been sent, or may be in .*look there before you send it again/);
    // Nothing said that a dialog opened.
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    w.unmount();
  });

  it("keeps following a turn that went on after its dialog was answered, and shows the next question", async () => {
    // The dialog was answered and the turn resumed; the cell still reads blocked. Not the idle nudge.
    let lookup: unknown = { question: null, dialogPending: false, idleNudge: false };
    let turns: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => Promise.resolve(String(url).includes("/api/question/") ? answers(lookup) : answers(page(turns)))),
    );
    const w = mountChat({ status: "blocked" });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-blocked"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    turns = [turn({ kind: "assistant", text: "carrying on" })];
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("carrying on");
    // The same turn asks again, and the status never moves.
    lookup = { question: asking("t2", "second"), dialogPending: true, idleNudge: false };
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(w.findAll('[data-testid="question-option"]').map((option) => option.text())).toEqual(["second"]);
    w.unmount();
  });
});
