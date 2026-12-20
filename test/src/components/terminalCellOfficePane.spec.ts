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
import { resetOfficeDrops } from "../../../src/composables/useOfficeChatDrop";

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
  resetChatDrafts();
  // A cell's chat-or-terminal choice is remembered here, and would carry into the next test.
  localStorage.clear();
  resetOfficeDrops();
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

  it("offers them again when a word left mid-composition is abandoned by leaving or closing the chat", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="chat-input"]').trigger("compositionstart");
    await w.get('[data-testid="chat-input"]').trigger("focusout");
    expect(examples(w)).toBe(true);
    await w.get('[data-testid="chat-input"]').trigger("compositionstart");
    await w.get('[data-testid="chat-terminal-btn"]').trigger("click");
    await flushPromises();
    expect(chat(w)).toBe(false);
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    expect(examples(w)).toBe(true);
    w.unmount();
  });

  it("does not offer them above a conversation that has something in it", async () => {
    officeMode.value = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answers({
          working: false,
          waiting: false,
          lastPrompt: null,
          question: null,
          view: { status: "ok", turns: [{ at: "2026-12-02T01:00:00.000Z", rows: [{ kind: "user", text: "hello" }] }], truncated: false },
          older: null,
        }),
      ),
    );
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(w.find('[data-testid="chat-user"]').exists()).toBe(true);
    expect(examples(w)).toBe(false);
    w.unmount();
  });

  it("does not offer them in a chat in the terminals", async () => {
    const w = mountCell({ expanded: true });
    await flushPromises();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    expect(chat(w)).toBe(true);
    expect(examples(w)).toBe(false);
    w.unmount();
  });
});

describe("TerminalCell, a file dropped on the office chat", () => {
  const SAVED = "/w/data/attachments/2026/12/0a.csv";
  // What the server answers for the dropped name: a .pptx as its PDF when one was made.
  const answerFor = (name: string, pdfMade: boolean) => {
    const original = `data/attachments/2026/12/0a${name.slice(name.lastIndexOf("."))}`;
    if (name.endsWith(".pptx") && pdfMade) {
      return {
        path: "data/attachments/2026/12/0a.pdf",
        originalPath: original,
        absolutePath: "/w/data/attachments/2026/12/0a.pdf",
        mimeType: "application/pdf",
      };
    }
    return { path: original, originalPath: original, absolutePath: `/w/${original}`, mimeType: "text/csv" };
  };
  const empty = { working: false, waiting: false, lastPrompt: null, question: null, view: { status: "ok", turns: [], truncated: false }, older: null };
  let attachments: string[] = [];
  // Whether the server made a PDF of a .pptx: the answer then names the PDF, not the file sent.
  let pdfMade = false;

  beforeEach(() => {
    attachments = [];
    pdfMade = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url !== "/api/attachments") return answers(empty);
        attachments.push(String(new Headers(init?.headers).get("x-drop-filename")));
        return {
          ok: true,
          status: 200,
          json: async () => answerFor(String(new Headers(init?.headers).get("x-drop-filename")), pdfMade),
        };
      }),
    );
  });

  function drag(target: Element, type: string, files: File[] = []): void {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files } });
    target.dispatchEvent(event);
  }
  const csv = new File(["a,b"], "sales.csv", { type: "text/csv" });
  const input = (w: VueWrapper) => w.get<HTMLTextAreaElement>('[data-testid="chat-input"]');

  async function dropCsv(w: VueWrapper): Promise<void> {
    const view = w.get('[data-testid="chat-view"]').element;
    drag(view, "dragenter");
    await flushPromises();
    expect(w.find('[data-testid="office-drop-overlay"]').exists()).toBe(true);
    drag(view, "drop", [csv]);
    await flushPromises();
  }

  it("puts it into the workspace, offers what to do with it, and a choice fills the box and focuses it", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await dropCsv(w);
    expect(attachments).toEqual(["sales.csv"]);
    expect(w.find('[data-testid="office-drop-overlay"]').exists()).toBe(false);
    expect(w.get('[data-testid="office-drop-card"]').text()).toContain("sales.csv");
    await w.get('[data-testid="office-drop-suggest-chart"]').trigger("click");
    await flushPromises();
    expect(input(w).element.value).toBe(officeEn.officeDrop.suggest.chart.ask.replace("{path}", SAVED));
    expect(document.activeElement).toBe(input(w).element);
    expect(w.find('[data-testid="office-drop-card"]').exists()).toBe(false);
    w.unmount();
  });

  it("puts the request after what was typed, never over it", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await input(w).setValue("Use the March figures.");
    await dropCsv(w);
    await w.get('[data-testid="office-drop-suggest-figures"]').trigger("click");
    expect(input(w).element.value).toBe(`Use the March figures.\n\n${officeEn.officeDrop.suggest.figures.ask.replace("{path}", SAVED)}`);
    w.unmount();
  });

  it("offers a file picker beside the examples, opening the cell's own file input", async () => {
    officeMode.value = true;
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await w.get('[data-testid="office-drop-choose"]').trigger("click");
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toBe(w.get('[data-testid="office-drop-input"]').element);
    click.mockRestore();
    w.unmount();
  });

  it("takes another file dropped on the card itself, which the chat underneath never sees", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await dropCsv(w);
    const card = w.get('[data-testid="office-drop-card"]').element;
    drag(card, "dragenter");
    drag(card, "drop", [new File(["x"], "next.docx")]);
    await flushPromises();
    expect(attachments).toEqual(["sales.csv", "next.docx"]);
    expect(w.find('[data-testid="office-drop-suggest-summarise"]').exists()).toBe(true);
    w.unmount();
  });

  it("keeps the card in place under the overlay while a file is dragged over it", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await dropCsv(w);
    const button = w.get('[data-testid="office-drop-suggest-chart"]').element;
    drag(button, "dragenter");
    await flushPromises();
    expect(w.find('[data-testid="office-drop-overlay"]').exists()).toBe(true);
    expect(button.isConnected).toBe(true);
    drag(button, "dragleave");
    await flushPromises();
    expect(w.find('[data-testid="office-drop-overlay"]').exists()).toBe(false);
    w.unmount();
  });

  it.each([
    ["no PDF was made of a .pptx", "deck.pptx", false, true],
    ["a PDF was made of a .pptx", "deck.pptx", true, false],
    ["the file is not a .pptx", "notes.docx", false, false],
  ])("says LibreOffice would help only when %s", async (_label, name, made, noted) => {
    pdfMade = made;
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    const view = w.get('[data-testid="chat-view"]').element;
    drag(view, "dragenter");
    drag(view, "drop", [new File(["x"], name)]);
    await flushPromises();
    expect(w.find('[data-testid="office-drop-card"]').exists()).toBe(true);
    const note = w.find('[data-testid="office-drop-slides-note"]');
    expect(note.exists()).toBe(noted);
    if (noted) expect(note.text()).toBe(officeEn.officeDrop.slidesUnconverted);
    w.unmount();
  });

  it("asks about the PDF when one was made of a dropped .pptx", async () => {
    pdfMade = true;
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    const view = w.get('[data-testid="chat-view"]').element;
    drag(view, "dragenter");
    drag(view, "drop", [new File(["x"], "deck.pptx")]);
    await flushPromises();
    await w.get('[data-testid="office-drop-suggest-summariseSlides"]').trigger("click");
    expect((w.get('[data-testid="chat-input"]').element as HTMLTextAreaElement).value).toContain("/w/data/attachments/2026/12/0a.pdf");
    w.unmount();
  });

  it("keeps the card waiting for a choice when the cell is mounted anew", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    await dropCsv(w);
    w.unmount();
    const again = mountCell({ inCollectionPane: true });
    await flushPromises();
    expect(again.find('[data-testid="office-drop-suggest-chart"]').exists()).toBe(true);
    again.unmount();
  });

  it("uploads the file picked in the cell's file input", async () => {
    officeMode.value = true;
    const w = mountCell({ inCollectionPane: true });
    await flushPromises();
    const picker = w.get('[data-testid="office-drop-input"]');
    Object.defineProperty(picker.element, "files", { value: [csv], configurable: true });
    await picker.trigger("change");
    await flushPromises();
    expect(attachments).toEqual(["sales.csv"]);
    w.unmount();
  });

  it("takes no file in a chat in the terminals", async () => {
    const w = mountCell({ expanded: true });
    await flushPromises();
    await w.get('[data-testid="cell-chat-btn"]').trigger("click");
    await flushPromises();
    const view = w.get('[data-testid="chat-view"]').element;
    drag(view, "dragenter");
    drag(view, "drop", [csv]);
    await flushPromises();
    expect(w.find('[data-testid="office-drop-overlay"]').exists()).toBe(false);
    expect(w.find('[data-testid="office-drop-card"]').exists()).toBe(false);
    expect(attachments).toEqual([]);
    w.unmount();
  });
});
