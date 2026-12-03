import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { asking, answers, page, mountChat, restoreChatMocks, useChatClock } from "./chatViewHarness";

// What stays put while the conversation around it changes: a tool block the reader opened, and the
// newest reply at the bottom when a pane opens under it (#3631).

beforeEach(useChatClock);
afterEach(restoreChatMocks);

const FOLLOW_MS = 1500;
const at = (minute: number) => `2026-11-28T01:${String(minute).padStart(2, "0")}:00.000Z`;
const toolTurn = (minute: number, prompt: string, output: string) => ({
  at: at(minute),
  rows: [
    { kind: "user", text: prompt },
    { kind: "tool", text: "Read", call: true },
    { kind: "tool", text: output },
  ],
});

describe("ChatView, an opened tool block", () => {
  it("stays opened on its own turn when the newest page drops the oldest turn", async () => {
    let turns = [toolTurn(1, "first", "one-out"), toolTurn(2, "second", "two-out")];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(answers(page(turns)))),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.findAll('[data-testid="chat-tool-toggle"]')[1]?.trigger("click");
    expect(w.text()).toContain("two-out");
    // The line budget evicts from the front: the turn opened is now the FIRST one on the page.
    turns = [toolTurn(2, "second", "two-out"), toolTurn(3, "third", "three-out")];
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    expect(w.text()).toContain("two-out");
    expect(w.text()).not.toContain("three-out");
    w.unmount();
  });

  it("stays closed when a turn the reader never opened takes the slot of one they did", async () => {
    let turns = [toolTurn(1, "first", "one-out"), toolTurn(2, "second", "two-out")];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(answers(page(turns)))),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.findAll('[data-testid="chat-tool-toggle"]')[0]?.trigger("click");
    expect(w.text()).toContain("one-out");
    turns = [toolTurn(2, "second", "two-out"), toolTurn(3, "third", "three-out")];
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    expect(w.text()).not.toContain("two-out");
    expect(w.text()).not.toContain("one-out");
    w.unmount();
  });
});

/** A scroller whose height is what the browser would give it: the question pane, when up, takes
 *  `paneHeight` out of it. jsdom lays nothing out, so the geometry is supplied. */
function layOut(w: VueWrapper, paneHeight: number) {
  const el = w.get('[data-testid="chat-scroll"]').element;
  const box = { scrollTop: 0 };
  const full = 600;
  const content = 1000;
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => content });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => (w.find('[data-testid="chat-question"]').exists() ? full - paneHeight : full) });
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    get: () => box.scrollTop,
    set: (value: number) => {
      box.scrollTop = Math.max(0, Math.min(value, content - el.clientHeight));
    },
  });
  box.scrollTop = content - full;
  return { el, bottomGap: () => content - box.scrollTop - el.clientHeight };
}

/** jsdom has no ResizeObserver. This one fires when told to, as a browser does after a layout. */
function stubResizeObserver(): () => void {
  const observers: FakeResizeObserver[] = [];
  class FakeResizeObserver {
    targets: Element[] = [];
    readonly callback: (entries: unknown[], observer: FakeResizeObserver) => void;
    constructor(callback: (entries: unknown[], observer: FakeResizeObserver) => void) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target: Element) {
      this.targets.push(target);
    }
    unobserve() {}
    disconnect() {
      this.targets = [];
    }
    fire() {
      if (this.targets.length > 0) this.callback([], this);
    }
  }
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  return () => observers.forEach((observer) => observer.fire());
}

describe("ChatView, the newest reply when the question pane opens", () => {
  let question: unknown = null;
  beforeEach(() => {
    question = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(page([toolTurn(1, "ask", "out")])))),
    );
  });

  async function openPane(w: VueWrapper, laidOut: ReturnType<typeof layOut>, fireLayout: () => void) {
    question = asking("t1", "Yes");
    await w.setProps({ status: "blocked" });
    await flushPromises();
    expect(w.find('[data-testid="chat-question"]').exists()).toBe(true);
    fireLayout();
    await flushPromises();
    return laidOut.bottomGap();
  }

  it("keeps the bottom in view for a reader who was at the bottom", async () => {
    const fireLayout = stubResizeObserver();
    const w = mountChat({ status: "working" });
    await flushPromises();
    const laidOut = layOut(w, 300);
    expect(laidOut.bottomGap()).toBe(0);
    expect(await openPane(w, laidOut, fireLayout)).toBe(0);
    w.unmount();
  });

  it("leaves a reader who scrolled up where they are", async () => {
    const fireLayout = stubResizeObserver();
    const w = mountChat({ status: "working" });
    await flushPromises();
    const laidOut = layOut(w, 300);
    laidOut.el.scrollTop = 0;
    laidOut.el.dispatchEvent(new Event("scroll"));
    await openPane(w, laidOut, fireLayout);
    expect(laidOut.el.scrollTop).toBe(0);
    w.unmount();
  });
});

describe("ChatView, over a session nothing has been said in", () => {
  // The cell keeps a window onto the terminal open at the top until the first turn (chatStarting.ts).
  // What the conversation begins with — the note it starts from, or that nothing has been said —
  // is at the top too, and was drawn under that window.
  const inCell = () => {
    const cell = document.createElement("div");
    cell.className = "cell-inner";
    document.body.append(cell);
    return cell;
  };
  const scrollerOf = (w: VueWrapper) => w.get('[data-testid="chat-scroll"]').element as HTMLElement;

  it("begins below the window, and at the top again once a turn exists", async () => {
    let view: unknown = { view: { status: "none" }, older: null };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(answers(view))),
    );
    const cell = inCell();
    const w = mountChat({ status: "working", peek: true, peekBottom: 120 }, {}, cell);
    await flushPromises();
    expect(scrollerOf(w).style.paddingTop).toBe("148px");
    view = page([toolTurn(1, "first", "one-out")]);
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    expect(scrollerOf(w).style.paddingTop).toBe("");
    w.unmount();
    cell.remove();
  });

  it("leaves a conversation that has turns where it is when a window opens for a dialog", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(answers(page([toolTurn(1, "first", "one-out")])))),
    );
    const cell = inCell();
    const w = mountChat({ peek: true, peekBottom: 300 }, {}, cell);
    await flushPromises();
    expect(scrollerOf(w).style.paddingTop).toBe("");
    w.unmount();
    cell.remove();
  });
});
