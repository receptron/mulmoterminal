import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import ChatView from "../../../src/components/ChatView.vue";
import { STOP_SETTLE_MS } from "../../../src/components/chatStop";

// The chat view: a cell's session as a conversation with an input box. What is worth
// pinning is the part a person would feel — a message is sent once and only when meant, the view
// follows a running turn without moving a reader, and a session blocked on something only the
// terminal can show SAYS so instead of sitting silent.

const turn = (...rows: { kind: string; text: string; call?: boolean }[]) => ({ at: "2026-11-28T01:00:00.000Z", rows });
const page = (turns: unknown[], status = "ok") => ({ view: { status, turns, truncated: false }, older: null });
const answers = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });

/** Routes by URL: the transcript answers `transcript()` as of the moment it is asked, and the
 *  open-question lookup answers `question`. */
const stubFetch = (transcript: () => unknown, question: unknown = null) => {
  const fn = vi.fn((url: string) => Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(transcript())));
  vi.stubGlobal("fetch", fn);
  return fn;
};

/** The answer route, matched by PATH: the chat adds a query naming itself, and a mock matching the
 *  end of the whole URL stopped matching without any test noticing (Codex round 1). */
const isAnswerUrl = (url: unknown): boolean => (String(url).split("?")[0] ?? "").endsWith("/answer");

const mountChat = (props: Record<string, unknown> = {}) =>
  mount(ChatView, { props: { sessionId: "s1", cwd: "/repo", status: "idle", send: () => true, ...props }, attachTo: document.body });

beforeEach(() => {
  vi.useFakeTimers();
  // The faked clock starts at zero, which the IME guard reads as "a composition ended just now"
  // (useImeAwareEnter.ts measures from its last `compositionend`, and none is also zero).
  vi.advanceTimersByTime(1000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ChatView", () => {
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

  it("sends on Enter, keeps a new line on Shift+Enter, and leaves an IME's Enter alone", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(() => true);
    const w = mountChat({ send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("こんにちは");
    await input.trigger("keydown", { key: "Enter", isComposing: true });
    await input.trigger("keydown", { key: "Enter", shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    await input.trigger("keydown", { key: "Enter" });
    expect(send).toHaveBeenCalledExactlyOnceWith("こんにちは");
    expect((input.element as HTMLTextAreaElement).value).toBe("");
    expect(w.get('[data-testid="chat-pending"]').text()).toBe("こんにちは");
    w.unmount();
  });

  it("does not send on the Enter Safari delivers after it has already ended the composition", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(() => true);
    const w = mountChat({ send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("こんにち");
    // Safari's order: compositionend first, then the confirming keydown with isComposing false.
    await input.trigger("compositionstart");
    await input.trigger("compositionend");
    await input.trigger("keydown", { key: "Enter", isComposing: false });
    expect(send).not.toHaveBeenCalled();
    w.unmount();
  });

  it("reports the conversation displayed only for a read that worked, and that began in the present state", async () => {
    let fail = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => (fail ? Promise.reject(new Error("offline")) : Promise.resolve(answers(page([turn({ kind: "assistant", text: "reply" })]))))),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    const shown = w.emitted("displayed")?.length ?? 0;
    expect(shown).toBeGreaterThan(0);
    // The read that would bring the final answer fails: nothing new was shown, so nothing is reported.
    fail = true;
    await w.setProps({ status: "done" });
    await flushPromises();
    expect(w.emitted("displayed")).toHaveLength(shown);
    w.unmount();
  });

  it("does not report displayed for a read that was out across done, working and done again", async () => {
    const out: ((payload: unknown) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => out.push((payload) => resolve(answers(payload))))),
    );
    const w = mountChat({ status: "done" });
    await flushPromises(); // the first read is out, started while `done`
    await w.setProps({ status: "working" });
    await w.setProps({ status: "done" }); // the same word, a different turn
    out[0]?.(page([turn({ kind: "assistant", text: "the earlier reply" })]));
    await flushPromises();
    expect(w.emitted("displayed")).toBeUndefined();
    w.unmount();
  });

  it("reads again when the cell becomes the one being looked at", async () => {
    const fetched = stubFetch(() => page([turn({ kind: "assistant", text: "reply" })]));
    const w = mountChat({ status: "done", attended: false });
    await flushPromises();
    const before = fetched.mock.calls.length;
    await w.setProps({ attended: true });
    await flushPromises();
    expect(fetched.mock.calls.length).toBeGreaterThan(before);
    w.unmount();
  });

  it("does not report an unreadable conversation as displayed", async () => {
    stubFetch(() => page([], "too-large"));
    const w = mountChat({ status: "done" });
    await flushPromises();
    expect(w.emitted("displayed")).toBeUndefined();
    w.unmount();
  });

  // The turn fixture began at 2026-11-28T01:00Z; the press is placed either side of it.
  const TURN_BEGAN = Date.parse("2026-11-28T01:00:00.000Z");

  it("comes back still stopped when the cell remembers Stop was pressed on this turn", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "go" })]));
    const w = mountChat({ status: "working", stoppedAt: TURN_BEGAN + 5000 });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(false);
    w.unmount();
  });

  it("forgets the Stop when a newer turn has started, as one typed into the terminal does", async () => {
    // Stop, go to the terminal, submit another prompt there, come back: the status never moved.
    stubFetch(() => page([turn({ kind: "user", text: "typed in the terminal" }, { kind: "assistant", text: "new reply" })]));
    const w = mountChat({ status: "working", stoppedAt: TURN_BEGAN - 5000 });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(true);
    expect(w.emitted("update:stoppedAt")?.at(-1)).toEqual([null]);
    w.unmount();
  });

  it("strips control bytes, so a pasted escape cannot end the paste early", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(() => true);
    const w = mountChat({ send });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').setValue(`one${String.fromCharCode(27)}[201~\ntwo`);
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    expect(send).toHaveBeenCalledExactlyOnceWith("one[201~\ntwo");
    w.unmount();
  });

  it("keeps the draft and says so when the message could not be delivered", async () => {
    stubFetch(() => page([]));
    const w = mountChat({ send: () => false });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("hello");
    await input.trigger("keydown", { key: "Enter" });
    expect((input.element as HTMLTextAreaElement).value).toBe("hello");
    expect(w.find('[data-testid="chat-send-failed"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-pending"]').exists()).toBe(false);
    w.unmount();
  });

  it("follows a running turn, and drops the pending echo once the transcript has moved", async () => {
    let turns: unknown[] = [];
    const fetched = stubFetch(() => page(turns));
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').setValue("go");
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    expect(w.find('[data-testid="chat-pending"]').exists()).toBe(true);
    turns = [turn({ kind: "user", text: "go" }, { kind: "assistant", text: "on it" })];
    const before = fetched.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1600);
    await flushPromises();
    expect(fetched.mock.calls.length).toBeGreaterThan(before);
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("on it");
    expect(w.find('[data-testid="chat-pending"]').exists()).toBe(false);
    w.unmount();
  });

  it("does not poll a session that is idle", async () => {
    const fetched = stubFetch(() => page([]));
    const w = mountChat({ status: "idle" });
    await flushPromises();
    const before = fetched.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetched.mock.calls).toHaveLength(before);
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
    const send = vi.fn(() => true);
    const w = mountChat({ status: "blocked", send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("yes");
    await input.trigger("keydown", { key: "Enter" });
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    expect(send).not.toHaveBeenCalled();
    expect((input.element as HTMLTextAreaElement).value).toBe("yes");
    expect(w.find('[data-testid="chat-send-paused"]').exists()).toBe(true);
    await w.setProps({ status: "working" });
    await input.trigger("keydown", { key: "Enter" });
    expect(send).toHaveBeenCalledExactlyOnceWith("yes");
    w.unmount();
  });

  it("brings the keyboard back when the terminal underneath is focused", async () => {
    stubFetch(() => page([]));
    const w = mountChat();
    await flushPromises();
    // The terminal is the chat's sibling in the cell, so its input goes beside the mounted view.
    const cell = w.element.parentElement as HTMLElement;
    const xterm = document.createElement("textarea");
    xterm.className = "xterm-helper-textarea";
    const other = document.createElement("input");
    cell.append(xterm, other);
    const input = w.get('[data-testid="chat-input"]').element;
    xterm.focus();
    expect(document.activeElement).toBe(input);
    // Only the terminal's own input is taken back: the cell's other controls keep the focus they are given.
    other.focus();
    expect(document.activeElement).toBe(other);
    w.unmount();
  });

  it("keeps the message box open for an idle nudge, which reads blocked and asks nothing", async () => {
    const fetched = vi.fn((url: string) =>
      Promise.resolve(String(url).includes("/api/question/") ? answers({ question: null, dialogPending: false }) : answers(page([]))),
    );
    vi.stubGlobal("fetch", fetched);
    const send = vi.fn(() => true);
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
    expect(send).toHaveBeenCalledExactlyOnceWith("hello");
    w.unmount();
  });

  it("follows a turn sent during an idle nudge, and finds the dialog it opens, though the status never moves", async () => {
    let dialogPending = false;
    let turns: unknown[] = [];
    const fetched = vi.fn((url: string) =>
      Promise.resolve(String(url).includes("/api/question/") ? answers({ question: null, dialogPending }) : answers(page(turns))),
    );
    vi.stubGlobal("fetch", fetched);
    const w = mountChat({ status: "blocked" }); // an interrupted turn, then the nudge: blocked, and staying so
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("next");
    await input.trigger("keydown", { key: "Enter" });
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
    const send = vi.fn(() => true);
    const w = mountChat({ status: "working", send }); // the status is behind: a dialog opened while the terminal was viewed
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("yes");
    await input.trigger("keydown", { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    expect(w.find('[data-testid="chat-entry-check"]').exists()).toBe(true);
    lookup.answer?.({ question: null, dialogPending: true });
    await flushPromises();
    // The host says a dialog is pending: blocked, though the status still reads working.
    await input.trigger("keydown", { key: "Enter" });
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

  it("reads an interrupted turn as stopped, though no hook ever says the turn ended", async () => {
    stubFetch(() =>
      page([turn({ kind: "user", text: "go" }, { kind: "assistant", text: "starting" }, { kind: "user", text: "[Request interrupted by user]" })]),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(false);
    expect(w.get('[data-testid="chat-stopped"]').text()).toBe("Stopped");
    expect(w.findAll('[data-testid="chat-user"]')).toHaveLength(1);
    w.unmount();
  });

  it("stops showing a turn as running the moment Stop is pressed, and shows it again on the next send", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "go" })]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(STOP_SETTLE_MS);
    await w.get('[data-testid="chat-input"]').setValue("again");
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    w.unmount();
  });

  it("reads the interruption record as it really arrives: an unknown row, with the prompt repeated", async () => {
    stubFetch(() =>
      page([turn({ kind: "user", text: "next" }, { kind: "unknown", text: "[Request interrupted by user]\n" }, { kind: "unknown", text: "next" })]),
    );
    const w = mountChat({ status: "idle" });
    await flushPromises();
    expect(w.get('[data-testid="chat-stopped"]').text()).toBe("Stopped");
    expect(w.findAll('[data-testid="chat-user"]')).toHaveLength(1);
    w.unmount();
  });

  it("says why there is nothing to show when the conversation cannot be read, rather than that nothing was said", async () => {
    stubFetch(() => page([], "too-large"));
    const w = mountChat();
    await flushPromises();
    expect(w.find('[data-testid="chat-unreadable"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-empty"]').exists()).toBe(false);
    await w.get('[data-testid="chat-unreadable-terminal-btn"]').trigger("click");
    expect(w.emitted("terminal")).toHaveLength(1);
    w.unmount();
  });

  it("does the same for an agent whose conversation no reader here can read", async () => {
    stubFetch(() => page([], "not-supported"));
    const w = mountChat();
    await flushPromises();
    expect(w.find('[data-testid="chat-unreadable-terminal-btn"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-empty"]').exists()).toBe(false);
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

  it("holds a send until the Ctrl-C that follows Stop has gone out", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(() => true);
    const w = mountChat({ status: "working", send });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("next");
    await input.trigger("keydown", { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(STOP_SETTLE_MS);
    await input.trigger("keydown", { key: "Enter" });
    expect(send).toHaveBeenCalledExactlyOnceWith("next");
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
    const ask = (toolUseId: string, label: string) => ({
      sessionId: "s1",
      toolUseId,
      questions: [{ question: "Which?", multiSelect: false, options: [{ label }] }],
    });
    let current = ask("t1", "first");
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
    current = ask("t2", "second");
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

  it("keeps the draft in the cell, so it outlives the view", async () => {
    stubFetch(() => page([]));
    const w = mountChat({ draft: "half written" });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    expect((input.element as HTMLTextAreaElement).value).toBe("half written");
    await input.setValue("half written, and more");
    expect(w.emitted("update:draft")?.at(-1)).toEqual(["half written, and more"]);
    w.unmount();
  });

  it("interrupts from the Stop button, which is only there while a turn runs", async () => {
    stubFetch(() => page([]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    expect(w.emitted("interrupt")).toHaveLength(1);
    await w.setProps({ status: "done" });
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(false);
    w.unmount();
  });
});
