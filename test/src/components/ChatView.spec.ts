import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { h, nextTick, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import ChatView from "../../../src/components/ChatView.vue";
import { turn, page, answers, stubFetch, mountChat, restoreChatMocks, useChatClock } from "./chatViewHarness";

// The chat view: a cell's session as a conversation with an input box. What is worth pinning is the
// part a person would feel — a message is sent once and only when meant, and the view follows a
// running turn without moving a reader. What it does when the session is waiting on a dialog is in
// ChatViewDialogs.spec.ts.

beforeEach(useChatClock);
afterEach(restoreChatMocks);

/** Every piece of text drawn, in order: nothing drawn in the wrong place or by mistake is missed. */
const textsIn = (node: Node): string[] =>
  node.nodeType === Node.TEXT_NODE ? [node.textContent?.trim() ?? ""].filter(Boolean) : [...node.childNodes].flatMap(textsIn);

describe("ChatView", () => {
  it("sends on Enter, keeps a new line on Shift+Enter, and leaves an IME's Enter alone", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(async () => "sent" as const);
    const w = mountChat({ send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("こんにちは");
    await input.trigger("keydown", { key: "Enter", isComposing: true });
    await input.trigger("keydown", { key: "Enter", shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("こんにちは");
    expect((input.element as HTMLTextAreaElement).value).toBe("");
    expect(w.get('[data-testid="chat-pending"]').text()).toBe("こんにちは");
    w.unmount();
  });

  it("does not send on the Enter Safari delivers after it has already ended the composition", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(async () => "sent" as const);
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
  /** ChatView's FOLLOW_MS: how often a running turn is re-read. */
  const FOLLOW_MS = 1500;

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
    const send = vi.fn(async () => "sent" as const);
    const w = mountChat({ send });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').setValue(`one${String.fromCharCode(27)}[201~\ntwo`);
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("one[201~\ntwo");
    w.unmount();
  });

  it("sends one at a time", async () => {
    stubFetch(() => page([]));
    const out: ((outcome: "sent") => void)[] = [];
    const send = vi.fn(() => new Promise<"sent">((resolve) => out.push(resolve)));
    const w = mountChat({ send });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("once");
    await input.trigger("keydown", { key: "Enter" });
    await input.trigger("keydown", { key: "Enter" });
    expect(send).toHaveBeenCalledTimes(1);
    out[0]?.("sent");
    await flushPromises();
    expect((input.element as HTMLTextAreaElement).value).toBe("");
    w.unmount();
  });

  it("keeps the draft and says so when the message could not be delivered", async () => {
    stubFetch(() => page([]));
    const w = mountChat({ send: async () => "failed" as const });
    await flushPromises();
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("hello");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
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
    await flushPromises();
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

  // The terminal is mounted first, and a new session's has the keyboard before there is a chat.
  it.each([
    [false, '[data-testid="chat-input"]'],
    [true, ".xterm-helper-textarea"],
  ])("takes the keyboard from a terminal that already has it, unless it is a peek (peek: %s)", async (peek, holder) => {
    stubFetch(() => page([]));
    const chat = { sessionId: "s1", cwd: "/repo", status: "idle" as const, send: async () => "sent" as const, interrupt: async () => true, peek };
    const shown = ref(false);
    const cell = mount(() => h("div", [h("textarea", { class: "xterm-helper-textarea" }), shown.value ? h(ChatView, chat) : null]), {
      attachTo: document.body,
    });
    cell.get<HTMLTextAreaElement>(".xterm-helper-textarea").element.focus();
    shown.value = true;
    await nextTick();
    expect(document.activeElement).toBe(cell.get(holder).element);
    cell.unmount();
  });

  it("leaves the keyboard with another cell's terminal", async () => {
    stubFetch(() => page([]));
    const neighbour = document.body.appendChild(document.createElement("textarea"));
    neighbour.className = "xterm-helper-textarea";
    neighbour.focus();
    const cell = mountChat();
    expect(document.activeElement).toBe(neighbour);
    cell.unmount();
    neighbour.remove();
  });

  it("reads an interrupted turn as stopped, though no hook ever says the turn ended", async () => {
    stubFetch(() =>
      page([
        turn(
          { kind: "user", text: "go" },
          { kind: "assistant", text: "starting" },
          { kind: "user", text: "[Request interrupted by user]", interruption: true },
        ),
      ]),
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
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    await w.get('[data-testid="chat-input"]').setValue("again");
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    w.unmount();
  });

  // After an interruption the status stays `working` (no hook says the turn ended), so the next
  // prompt typed in the terminal moves nothing either. The reads that go on meanwhile are the only
  // thing that finds that turn: stopping them while the view shows "stopped" would leave a running
  // turn shown as stopped (#3631, item 3).
  it("keeps reading after an interruption, which is how a turn typed in the terminal is found", async () => {
    const interrupted = page([turn({ kind: "user", text: "go" }, { kind: "user", text: "[Request interrupted by user]", interruption: true })]);
    let current = interrupted;
    stubFetch(() => current);
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    const typed = { at: "2026-11-28T01:05:00.000Z", rows: [{ kind: "user", text: "typed in the terminal" }] };
    current = page([turn({ kind: "user", text: "go" }, { kind: "user", text: "[Request interrupted by user]", interruption: true }), typed]);
    await vi.advanceTimersByTimeAsync(FOLLOW_MS);
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    w.unmount();
  });

  it("shows a message that merely starts with the interruption words, and keeps the turn running", async () => {
    const quoted = "[Request interrupted by user] why does this appear?";
    stubFetch(() => page([turn({ kind: "user", text: "fix it" }, { kind: "user", text: quoted })]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.findAll('[data-testid="chat-user"] > p').map((row) => row.text())).toEqual(["fix it", quoted]);
    expect(w.find('[data-testid="chat-stopped"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    w.unmount();
  });

  // `unknown` is not drawn, but a cut landing on one still means what follows it is missing. The
  // words of an interruption are not drawn either: the chat says "Stopped".
  it.each([
    ["user", { kind: "user", text: "head" }, ["head", "…cut here"]],
    ["empty user", { kind: "user", text: "" }, ["…cut here"]],
    ["assistant", { kind: "assistant", text: "head" }, ["head", "…cut here"]],
    ["unknown", { kind: "unknown", text: "head" }, ["…cut here"]],
    ["interruption", { kind: "user", text: "[Request inter", interruption: true }, ["Stopped", "…cut here"]],
  ])("marks a clipped %s row right where it was cut (#4250)", async (_, row, expected) => {
    const read = async (clipped: boolean) => {
      const rows = [
        { kind: "user", text: "go" },
        { kind: "assistant", text: "before" },
        { ...row, clipped },
        { kind: "user", text: "[Request interrupted by user]", interruption: true },
        { kind: "assistant", text: "after" },
      ];
      stubFetch(() => page([turn(...rows)]));
      const w = mountChat();
      await flushPromises();
      const drawn = textsIn(w.get('[data-testid="chat-scroll"]').element);
      w.unmount();
      return drawn;
    };
    expect(await read(true)).toEqual(["go", "before", ...expected, "Stopped", "after"]);
    expect(await read(false)).toEqual(["go", "before", ...expected.slice(0, -1), "Stopped", "after"]);
  });

  it("marks a clipped tool result once its block is open, after that result and not the next (#4250)", async () => {
    const rows = [
      { kind: "user", text: "go" },
      { kind: "tool", text: "Bash", call: true },
      { kind: "tool", text: "head of the output", clipped: true },
      { kind: "tool", text: "Read", call: true },
      { kind: "tool", text: "all of it" },
    ];
    stubFetch(() => page([turn(...rows)]));
    const w = mountChat();
    await flushPromises();
    expect(w.find('[data-testid="cut-here"]').exists()).toBe(false);
    await w.get('[data-testid="chat-tool-toggle"]').trigger("click");
    const body = w.findAll('pre, [data-testid="cut-here"]').map((n) => n.text());
    expect(body).toEqual(["Bash", "head of the output", "…cut here", "Read", "all of it"]);
    w.unmount();
  });

  it("says how many tool rows were left out, apart from the tools that follow (#4249)", async () => {
    const rows = [
      { kind: "user", text: "go" },
      { kind: "tool", text: "[earlier tool rows left out: 312]", omitted: 312 },
      { kind: "tool", text: "Bash", call: true },
      { kind: "assistant", text: "done" },
    ];
    stubFetch(() => page([turn(...rows)]));
    const w = mountChat();
    await flushPromises();
    expect(w.get('[data-testid="tools-omitted"]').text()).toContain("312");
    expect(w.findAll('[data-testid="chat-tool-toggle"]').map((n) => n.text())).toEqual([expect.stringMatching(/Bash$/)]);
    w.unmount();
  });

  it("keeps the opened tools open, and only them, when older ones are left out on the next read (#4249)", async () => {
    const tool = (text: string) => ({ kind: "tool", text });
    const said = (text: string) => ({ kind: "assistant", text });
    const reads = [
      [{ kind: "user", text: "go" }, tool("old"), said("one"), tool("kept"), said("two"), tool("other")],
      [
        { kind: "user", text: "go" },
        { kind: "tool", text: "[earlier tool rows left out: 1]", omitted: 1 },
        said("one"),
        tool("kept"),
        said("two"),
        tool("other"),
      ],
      [{ kind: "user", text: "go" }, { kind: "tool", text: "[earlier tool rows left out: 2]", omitted: 2 }, said("one"), said("two"), tool("other")],
    ];
    let read = 0;
    stubFetch(() => page([turn(...(reads[read] ?? []))]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.findAll('[data-testid="chat-tool-toggle"]')[1]?.trigger("click");
    const opened = () => w.findAll("pre").map((n) => n.text());
    expect(opened()).toEqual(["kept"]);
    read = 1;
    await w.setProps({ status: "done" });
    await flushPromises();
    expect(w.find('[data-testid="tools-omitted"]').exists()).toBe(true);
    expect(opened()).toEqual(["kept"]);
    read = 2;
    await w.setProps({ status: "working" });
    await w.setProps({ status: "done" });
    await flushPromises();
    expect(w.get('[data-testid="tools-omitted"]').text()).toContain("2");
    expect(opened()).toEqual([]);
    w.unmount();
  });

  it("draws an interruption on its own line, without hiding the prompt it followed", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "go" }, { kind: "user", text: "[Request interrupted by user for tool use]", interruption: true })]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.findAll('[data-testid="chat-user"]').map((bubble) => bubble.text())).toEqual(["go"]);
    expect(w.get('[data-testid="chat-stopped"]').text()).toBe("Stopped");
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    w.unmount();
  });

  it("shows a message typed in exactly the interruption's words as a message, and keeps the turn running (#4195)", async () => {
    const typed = "[Request interrupted by user]";
    stubFetch(() => page([turn({ kind: "user", text: "fix it" }, { kind: "user", text: typed })]));
    const w = mountChat({ status: "working" });
    await flushPromises();
    expect(w.findAll('[data-testid="chat-user"] > p').map((row) => row.text())).toEqual(["fix it", typed]);
    expect(w.find('[data-testid="chat-stopped"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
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

  // A Stop that never reached the host — it is down, restarting, or the session's terminal is gone —
  // has stopped nothing, and the chat's sends would be typed into the turn still running.
  it("keeps the turn running, and says so, when Stop did not reach the session", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "go" })]));
    const w = mountChat({ status: "working", interrupt: async () => false });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(true);
    expect(w.find('[data-testid="chat-stop-failed"]').exists()).toBe(true);
    expect(w.emitted("update:stoppedAt")).toBeUndefined();
    w.unmount();
  });

  it("drops that notice once a later Stop gets through", async () => {
    stubFetch(() => page([turn({ kind: "user", text: "go" })]));
    let connected = false;
    const w = mountChat({ status: "working", interrupt: async () => connected });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    await flushPromises();
    connected = true;
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="chat-stop-failed"]').exists()).toBe(false);
    expect(w.find('[data-testid="chat-working"]').exists()).toBe(false);
    w.unmount();
  });

  // The host queues a send behind Stop only once Stop has reached it; a send that got there first
  // would be typed ahead of Stop's Ctrl-C and emptied by it.
  it("holds a send, and a second Stop, until the Stop has reached the host", async () => {
    stubFetch(() => page([]));
    const send = vi.fn(async () => "sent" as const);
    let reached: (ok: boolean) => void = () => {};
    const interrupt = vi.fn(() => new Promise<boolean>((resolve) => (reached = resolve)));
    const w = mountChat({ status: "working", send, interrupt });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    expect(interrupt).toHaveBeenCalledTimes(1);
    const input = w.get('[data-testid="chat-input"]');
    await input.setValue("next");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).not.toHaveBeenCalled();
    reached(true);
    await flushPromises();
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith("next");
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
    const interrupt = vi.fn(async () => true);
    const w = mountChat({ status: "working", interrupt });
    await flushPromises();
    await w.get('[data-testid="chat-stop-btn"]').trigger("click");
    expect(interrupt).toHaveBeenCalledTimes(1);
    await w.setProps({ status: "done" });
    expect(w.find('[data-testid="chat-stop-btn"]').exists()).toBe(false);
    w.unmount();
  });
});
