// The cell under an open collection, in the office: a chat, as the office's enlarged conversation
// is, though the grid underneath has another cell enlarged and would make this one a thumbnail.
// In the terminals it stays what it was.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { officeMode } from "../../../src/composables/officeMode";
import { chatSendPath } from "../../../common/chatSend";
import { heldChatDraft, holdChatDraft, resetChatDrafts } from "../../../src/composables/chatDrafts";
import { officeEn } from "../../../src/i18n/office/en";

const listeners = vi.hoisted(() => new Map<string, ((data: unknown) => void)[]>());
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, fn: (data: unknown) => void) => {
      listeners.set(channel, [...(listeners.get(channel) ?? []), fn]);
      return () =>
        listeners.set(
          channel,
          (listeners.get(channel) ?? []).filter((each) => each !== fn),
        );
    },
    onReconnect: () => () => {},
  }),
}));
const publish = (channel: string, data: unknown): void => (listeners.get(channel) ?? []).forEach((fn) => fn(data));

vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "connectKey", "cwd", "hideHeader"],
    template: '<div class="stub-term"><slot name="header-actions" /></div>',
  },
}));

const SESSION = "66666666-6666-6666-6666-666666666666";
const UID = 8;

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
  listeners.clear();
  officeMode.value = false;
  resetChatDrafts();
  vi.unstubAllGlobals();
});

// The office keeps its own conversation enlarged, so the cell the pane holds is never the enlarged one.
function mountCell(props: { inCollectionPane?: boolean; expanded?: boolean } = {}): VueWrapper {
  return mount(TerminalCell, {
    attachTo: document.body,
    props: {
      uid: UID,
      cellId: String(UID),
      expanded: false,
      zoomed: true,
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

const chat = (w: VueWrapper): boolean => w.find('[data-testid="chat-view"]').exists();
const thumbnail = (w: VueWrapper): boolean => w.find('[data-testid="cockpit-header"]').exists();

describe("TerminalCell under a collection", () => {
  it("is a chat in the office", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(chat(w)).toBe(true);
    expect(thumbnail(w)).toBe(false);
    w.unmount();
  });

  it("shows its terminal when asked, and the header that leads back to the chat", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="chat-terminal-btn"]').trigger("click");
    await flushPromises();
    expect(chat(w)).toBe(false);
    expect(thumbnail(w)).toBe(false);
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    expect(chat(w)).toBe(true);
    w.unmount();
  });

  it("arrives with the request the office started the chat with in its message box", async () => {
    officeMode.value = true;
    holdChatDraft(SESSION, "track my tasks");
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect((w.get('[data-testid="chat-input"]').element as HTMLTextAreaElement).value).toBe("track my tasks");
    w.unmount();
  });

  it("shows a request that is put there after the cell came up", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    holdChatDraft(SESSION, "track my tasks");
    await flushPromises();
    expect((w.get('[data-testid="chat-input"]').element as HTMLTextAreaElement).value).toBe("track my tasks");
    w.unmount();
  });

  it("comes back to the chat when a request is put in its box while the terminal is looked at", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="chat-terminal-btn"]').trigger("click");
    await flushPromises();
    expect(chat(w)).toBe(false);
    holdChatDraft(SESSION, "track my tasks");
    await flushPromises();
    expect(chat(w)).toBe(true);
    expect((w.get('[data-testid="chat-input"]').element as HTMLTextAreaElement).value).toBe("track my tasks");
    w.unmount();
  });

  it("does not offer a message again when its send finishes after the cell was mounted anew", async () => {
    officeMode.value = true;
    const sent: ((res: { ok: boolean }) => void)[] = [];
    const reads = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith(chatSendPath(SESSION))) return await new Promise<never>((resolve) => sent.push(resolve as never));
      if (!reads) throw new Error("no fetch stub to fall back to");
      return await reads(url, init);
    });
    const first = mountCell({ inCollectionPane: true });
    await flushPromises();
    await first.get('[data-testid="chat-input"]').setValue("sent once");
    await first.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(sent).toHaveLength(1);
    first.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    const box = again.get('[data-testid="chat-input"]').element as HTMLTextAreaElement;
    expect(box.value).toBe("sent once");
    sent[0]?.({ ok: true });
    await flushPromises();
    expect(box.value).toBe("");
    // The send went through after the cell was mounted anew: the conversation is not empty.
    expect(again.find('[data-testid="office-guide"]').exists()).toBe(false);
    again.unmount();
  });

  it("keeps what was being written when the pane gives the cell back and takes it again", async () => {
    officeMode.value = true;
    const first = mountCell({ inCollectionPane: true });
    await flushPromises();
    await first.get('[data-testid="chat-input"]').setValue("half a message");
    // Another tab of the pane is chosen: the cell is mounted anew in the grid, then here again.
    first.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect((again.get('[data-testid="chat-input"]').element as HTMLTextAreaElement).value).toBe("half a message");
    await again.get('[data-testid="chat-input"]').setValue("");
    expect(heldChatDraft(SESSION)).toBe("");
    again.unmount();
  });

  it("stays a thumbnail in the office when the pane does not hold it", async () => {
    officeMode.value = true;
    const w = mountCell();
    await flushPromises();
    expect(chat(w)).toBe(false);
    expect(thumbnail(w)).toBe(true);
    w.unmount();
  });

  it("is left as it was in the terminals", async () => {
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(chat(w)).toBe(false);
    expect(thumbnail(w)).toBe(true);
    w.unmount();
  });
});

describe("TerminalCell, the examples in an office chat nothing has been said in", () => {
  const examples = (w: VueWrapper): boolean => w.find('[data-testid="office-guide"]').exists();
  const box = (w: VueWrapper): HTMLTextAreaElement => w.get('[data-testid="chat-input"]').element as HTMLTextAreaElement;

  it("offers them while the box is empty, and a choice fills the box and goes to it", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(examples(w)).toBe(true);
    await w.get('[data-testid="office-guide-start-minutes"]').trigger("click");
    await flushPromises();
    expect(box(w).value).toBe(officeEn.officeGuide.documents.minutes.ask);
    expect(examples(w)).toBe(false);
    expect(document.activeElement).toBe(box(w));
    await w.get('[data-testid="chat-input"]').setValue("");
    expect(examples(w)).toBe(true);
    await w.get('[data-testid="chat-input"]').setValue("my own words");
    expect(examples(w)).toBe(false);
    w.unmount();
  });

  it("does not offer them while a word is being composed in the box", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').trigger("compositionstart");
    expect(examples(w)).toBe(false);
    await w.get('[data-testid="chat-input"]').trigger("compositionend");
    expect(examples(w)).toBe(true);
    w.unmount();
  });

  it("offers them again in the conversation a /clear starts in the same session", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').setValue("hello");
    await w.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    w.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(examples(again)).toBe(false);
    publish("sessions", { id: SESSION, lastPrompt: "" });
    await flushPromises();
    expect(examples(again)).toBe(true);
    again.unmount();
  });

  it("does not let a send that finishes after a /clear mark the new conversation", async () => {
    officeMode.value = true;
    const sent: ((res: { ok: boolean }) => void)[] = [];
    const reads = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith(chatSendPath(SESSION))) return await new Promise<never>((resolve) => sent.push(resolve as never));
      if (!reads) throw new Error("no fetch stub to fall back to");
      return await reads(url, init);
    });
    const first = mountCell({ inCollectionPane: true });
    await flushPromises();
    await first.get('[data-testid="chat-input"]').setValue("before the clear");
    await first.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    first.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    publish("sessions", { id: SESSION, lastPrompt: "" });
    sent[0]?.({ ok: true });
    await flushPromises();
    expect(examples(again)).toBe(true);
    again.unmount();
  });

  it("does not offer them in the terminals", async () => {
    const w = mountCell({ expanded: true });
    await flushPromises();
    expect(examples(w)).toBe(false);
    w.unmount();
  });

  it("does not offer them again when the cell is mounted anew before the first turn is read", async () => {
    officeMode.value = true;
    const first = mountCell({ inCollectionPane: true });
    await flushPromises();
    await first.get('[data-testid="chat-input"]').setValue("hello");
    await first.get('[data-testid="chat-input"]').trigger("keydown", { key: "Enter" });
    await flushPromises();
    first.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(examples(again)).toBe(false);
    again.unmount();
  });
});
