// Where the keyboard goes when a cell's chat comes up (#3626): the cell's own toggle and the
// enlarged cell take it, a remount nobody asked for — un-zoom, reload — does not. The rule is
// chatFocus.ts; this pins the cell's wiring of it, including the one-tick toggle flag.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import ChatView from "../../../src/components/ChatView.vue";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { CLEAR_BOX_AFTER_MS } from "../../../common/chatSend";
import { noteEnlargedByClose, suppressAttachFocusUntilSettled } from "../../../src/composables/sortEntrantFocus";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "connectKey", "cwd", "hideHeader"],
    template: '<div class="stub-term"><slot name="header-actions" /></div>',
  },
}));

const SESSION = "55555555-5555-5555-5555-555555555555";
const UID = 7;
const CHAT_MODE_KEY = `mt-cell-chat-${UID}`;

const answers = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      answers({ working: false, waiting: false, lastPrompt: null, question: null, view: { status: "ok", turns: [], truncated: false }, older: null }),
    ),
  );
});
afterEach(() => {
  noteEnlargedByClose(null);
  localStorage.removeItem(CHAT_MODE_KEY);
  vi.unstubAllGlobals();
});

function mountCell(props: { expanded?: boolean; zoomed?: boolean; initialSessionId?: string } = {}): VueWrapper {
  return mount(TerminalCell, {
    attachTo: document.body,
    props: {
      uid: UID,
      cellId: String(UID),
      expanded: false,
      zoomed: false,
      initialSessionId: SESSION,
      initialCwd: null,
      defaultCwd: "/home/me/my-project",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
      ...props,
    },
  });
}

const chatInput = (w: VueWrapper): Element | undefined => w.find('[data-testid="chat-input"]').element;

describe("TerminalCell chat focus", () => {
  it("focuses the message box when the user turns the chat on in a tiled cell", async () => {
    const w = mountCell();
    await flushPromises();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    expect(chatInput(w)).toBeDefined();
    expect(document.activeElement).toBe(chatInput(w));
    w.unmount();
  });

  it("does not say that a message was not sent when nothing came back: the host may have typed it", async () => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell();
    await flushPromises();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await w.getComponent(ChatView).props("send")("hi")).toBe("lost");
    w.unmount();
  });

  // The host types a Ctrl-C after Stop's Escape. With the chat gone the terminal could be typed into, and that empties it.
  it.each([
    ["confirmed", 200],
    ["not confirmed", 409],
  ])("stays in the chat until Stop's Ctrl-C has gone out, the Escape being %s", async (_what, status) => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell();
    await flushPromises();
    vi.useFakeTimers();
    const asked: ((response: object) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => asked.push(resolve))),
    );
    const isStopped = w.getComponent(ChatView).props("interrupt")();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS * 2);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    asked.forEach((answer) => answer({ ...answers({}), ok: status === 200, status }));
    expect(await isStopped).toBe(status === 200);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS - 1);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(false);
    vi.useRealTimers();
    w.unmount();
  });

  it.each([
    ["before", true],
    ["after", false],
  ])("waits for a second Stop's Ctrl-C, the first having been answered %s it was pressed", async (_when, isAnsweredFirst) => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell();
    await flushPromises();
    vi.useFakeTimers();
    const asked: ((response: object) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => asked.push(resolve))),
    );
    const refuse = () => asked.shift()?.({ ...answers({}), ok: false, status: 409 });
    const stop = () => w.getComponent(ChatView).props("interrupt")();
    const first = stop();
    if (isAnsweredFirst) refuse();
    if (isAnsweredFirst) await first;
    const second = stop();
    if (!isAnsweredFirst) refuse();
    await first;
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS * 2);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    refuse();
    await second;
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS - 1);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(false);
    vi.useRealTimers();
    w.unmount();
  });

  it("does not focus a tiled chat that comes back after an un-zoom, though it was toggled on earlier", async () => {
    const w = mountCell();
    await flushPromises();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    // Another cell is enlarged: this one is a thumbnail and its chat goes away.
    await w.setProps({ zoomed: true });
    await flushPromises();
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(false);
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();
    await w.setProps({ zoomed: false });
    await flushPromises();
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
    w.unmount();
  });

  it("does not focus a remembered chat on a tiled cell's first mount, as on a reload", async () => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell();
    await flushPromises();
    expect(w.find('[data-testid="chat-input"]').exists()).toBe(true);
    expect(document.activeElement).not.toBe(chatInput(w));
    w.unmount();
  });

  it("focuses a remembered chat on the enlarged cell", async () => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell({ expanded: true, zoomed: true });
    await flushPromises();
    expect(document.activeElement).toBe(chatInput(w));
    w.unmount();
  });

  it("leaves the keyboard when the cell comes enlarged under a screen in front of the grid", async () => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const front = document.createElement("input");
    document.body.append(front);
    front.focus();
    suppressAttachFocusUntilSettled([UID]);
    const w = mountCell({ expanded: true, zoomed: true });
    await flushPromises();
    expect(chatInput(w)).toBeDefined();
    expect(document.activeElement).toBe(front);
    front.remove();
    w.unmount();
  });

  it.each([
    ["leaves the keyboard elsewhere when a closed cell handed it the place", UID],
    ["takes the keyboard when the user enlarged it", null],
  ])("a chat that comes up late %s", async (_what, noted) => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const elsewhere = document.body.appendChild(document.createElement("input"));
    elsewhere.focus();
    noteEnlargedByClose(noted);
    const w = mountCell({ expanded: true, zoomed: true });
    await flushPromises();
    expect(chatInput(w)).toBeDefined();
    expect(document.activeElement).toBe(noted === null ? chatInput(w) : elsewhere);
    elsewhere.remove();
    w.unmount();
  });

  // A thumbnail shows no chat, so being enlarged mounts it.
  it("leaves the keyboard when a closed cell handed it the place, and takes it when the user enlarges it later", async () => {
    localStorage.setItem(CHAT_MODE_KEY, SESSION);
    const w = mountCell({ zoomed: true });
    await flushPromises();
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();
    const enlarged = w.setProps({ expanded: true });
    suppressAttachFocusUntilSettled([UID]);
    await enlarged;
    await flushPromises();
    expect(chatInput(w)).toBeDefined();
    expect(document.activeElement).toBe(elsewhere);
    await w.setProps({ expanded: false });
    await w.setProps({ expanded: true });
    await flushPromises();
    expect(document.activeElement).toBe(chatInput(w));
    elsewhere.remove();
    w.unmount();
  });

  it("comes back as a chat for the session it was turned on for, and as a terminal for another", async () => {
    const first = mountCell();
    await flushPromises();
    await first.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    first.unmount();
    const same = mountCell();
    await flushPromises();
    expect(same.find('[data-testid="chat-view"]').exists()).toBe(true);
    same.unmount();
    // The cell was closed and its number given to a new session.
    const other = mountCell({ initialSessionId: "66666666-6666-4666-8666-666666666666" });
    await flushPromises();
    expect(other.find('[data-testid="chat-view"]').exists()).toBe(false);
    other.unmount();
  });

  it.each([
    ["may-be-typed", "chat-send-lost", "go ahead"],
    ["typed-not-sent", "chat-typed-not-sent", ""],
    ["dialog-open", "chat-blocked", "go ahead"],
    [null, "chat-send-failed", "go ahead"],
    ["its answer was cut short", "chat-send-lost", "go ahead"],
  ])("shows a send the host refused as %s for what it was", async (reason, shown, left) => {
    const w = mountCell();
    await flushPromises();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        init?.method === "POST" && url.includes("chat")
          ? { ok: false, status: 409, json: reason === "its answer was cut short" ? () => Promise.reject(new TypeError("cut")) : async () => ({ reason }) }
          : answers({ working: false, waiting: false, lastPrompt: null, question: null, view: { status: "ok", turns: [], truncated: false }, older: null }),
      ),
    );
    const input = w.get<HTMLTextAreaElement>('[data-testid="chat-input"]');
    await input.setValue("go ahead");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(w.find(`[data-testid="${shown}"]`).exists()).toBe(true);
    expect(input.element.value).toBe(left);
    w.unmount();
  });
});
