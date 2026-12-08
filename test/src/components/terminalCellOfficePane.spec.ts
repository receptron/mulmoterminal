// The cell under an open collection, in the office: a chat, as the office's enlarged conversation
// is, though the grid underneath has another cell enlarged and would make this one a thumbnail.
// In the terminals it stays what it was.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { officeMode } from "../../../src/composables/officeMode";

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
  officeMode.value = false;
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
