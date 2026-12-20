import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { answers, mountChat, restoreChatMocks, useChatClock } from "./chatViewHarness";

// The turns above the chat's newest page: scrolling up fetches them, a re-read of the newest page
// does not take them away, and the reader stays on the line they were reading.

beforeEach(useChatClock);
afterEach(restoreChatMocks);

const FOLLOW_MS = 1500;
const at = (minute: number) => `2026-12-02T01:${String(minute).padStart(2, "0")}:00.000Z`;
const turn = (minute: number) => ({ at: at(minute), rows: [{ kind: "user", text: `prompt ${minute}` }] });
const pageOf = (minutes: number[], older: string | null, status = "ok") => ({ view: { status, turns: minutes.map(turn), truncated: older !== null }, older });

/** Answers the newest page from `newest()` and an older page from `olderPages` by its cursor. */
function stubPages(newest: () => unknown, olderPages: Record<string, unknown>) {
  const fn = vi.fn((url: string) => {
    const address = String(url);
    if (address.includes("/api/question/")) return Promise.resolve(answers({ question: null }));
    const before = new URL(address, "https://host").searchParams.get("before");
    if (before === null) return Promise.resolve(answers(newest()));
    const older = olderPages[before];
    return older === undefined ? Promise.reject(new Error("offline")) : Promise.resolve(answers(older));
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const said = (w: VueWrapper) => w.findAll('[data-testid="chat-user"]').map((each) => each.text());
const scrollerOf = (w: VueWrapper) => w.get('[data-testid="chat-scroll"]').element as HTMLElement;
async function scrollToTop(w: VueWrapper): Promise<void> {
  scrollerOf(w).scrollTop = 0;
  await w.get('[data-testid="chat-scroll"]').trigger("scroll");
  await flushPromises();
}

describe("ChatView, the turns above the newest page", () => {
  it("fetches the page above when the reader scrolls to the top, and says so at the start", async () => {
    const fetched = stubPages(() => pageOf([5, 6], "c5"), { c5: pageOf([3, 4], "c3"), c3: pageOf([1, 2], null) });
    const w = mountChat();
    await flushPromises();
    expect(said(w)).toEqual(["prompt 5", "prompt 6"]);
    await scrollToTop(w);
    expect(said(w)).toEqual(["prompt 3", "prompt 4", "prompt 5", "prompt 6"]);
    expect(w.find('[data-testid="chat-head"]').exists()).toBe(false);
    await scrollToTop(w);
    expect(said(w)).toEqual(["prompt 1", "prompt 2", "prompt 3", "prompt 4", "prompt 5", "prompt 6"]);
    expect(w.get('[data-testid="chat-head"]').text()).toBe("The start of this conversation.");
    // Nothing more to ask for: another scroll to the top fetches nothing.
    const calls = fetched.mock.calls.length;
    await scrollToTop(w);
    expect(fetched.mock.calls).toHaveLength(calls);
    w.unmount();
  });

  it("asks for the page above with the session, the folder and the cursor it was handed", async () => {
    const fetched = stubPages(() => pageOf([5], "cursor 5"), { "cursor 5": pageOf([4], null) });
    const w = mountChat();
    await flushPromises();
    await scrollToTop(w);
    const asked = fetched.mock.calls.map(([url]) => new URL(String(url), "https://host")).find((url) => url.searchParams.has("before"));
    expect(asked?.pathname).toBe("/api/transcript/view");
    expect(Object.fromEntries(asked?.searchParams ?? [])).toEqual({ session: "s1", cwd: "/repo", before: "cursor 5" });
    w.unmount();
  });

  it("keeps what was fetched, and the turn the newest page drops, across a re-read", async () => {
    let newest = pageOf([5, 6], "c5");
    stubPages(() => newest, { c5: pageOf([3, 4], null) });
    const w = mountChat({ status: "working" });
    await flushPromises();
    await scrollToTop(w);
    // The conversation goes on: the line budget drops turn 5 from the front of the newest page.
    newest = pageOf([6, 7], "c6");
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    expect(said(w)).toEqual(["prompt 3", "prompt 4", "prompt 5", "prompt 6", "prompt 7"]);
    w.unmount();
  });

  it("keeps the reader on their line when a page is put above", async () => {
    stubPages(() => pageOf([5, 6], "c5"), { c5: pageOf([3, 4], null) });
    const w = mountChat();
    await flushPromises();
    const el = scrollerOf(w);
    // jsdom lays nothing out, so the height is told from what is drawn: 200 a message.
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => said(w).length * 200 });
    el.scrollTop = 30;
    const grows = vi.spyOn(el, "scrollTop", "set");
    await w.get('[data-testid="chat-scroll"]').trigger("scroll");
    await flushPromises();
    expect(said(w)).toHaveLength(4);
    // Two messages were put above: the line that was 30 down is now 430 down.
    expect(grows).toHaveBeenLastCalledWith(430);
    w.unmount();
  });

  it("does not call a failed read the start of the conversation, and does not ask again", async () => {
    const fetched = stubPages(() => pageOf([5, 6], "gone"), {});
    const w = mountChat();
    await flushPromises();
    await scrollToTop(w);
    expect(w.get('[data-testid="chat-head"]').text()).toBe("Couldn't read the turns before this one.");
    expect(said(w)).toEqual(["prompt 5", "prompt 6"]);
    const calls = fetched.mock.calls.length;
    await scrollToTop(w);
    expect(fetched.mock.calls).toHaveLength(calls);
    w.unmount();
  });

  it("drops what it holds when the view moves to another session", async () => {
    let newest = pageOf([5, 6], "c5");
    stubPages(() => newest, { c5: pageOf([3, 4], null) });
    const w = mountChat();
    await flushPromises();
    await scrollToTop(w);
    newest = pageOf([9], null);
    await w.setProps({ sessionId: "s2" });
    await flushPromises();
    expect(said(w)).toEqual(["prompt 9"]);
    expect(w.find('[data-testid="chat-head"]').exists()).toBe(false);
    w.unmount();
  });

  it("lets go of a long tail when the reader comes back to the bottom of a conversation at rest", async () => {
    const MANY = 201; // one past chatEarlier.ts HELD_TURNS_MAX
    const above = Array.from({ length: MANY }, (_, index) => index);
    const fetched = stubPages(() => pageOf([900, 901], "c900"), { c900: pageOf(above, null) });
    const w = mountChat();
    await flushPromises();
    await scrollToTop(w);
    expect(said(w)).toHaveLength(MANY + 2);
    // jsdom has no layout: a scroller with no height reads as "at the bottom".
    await w.get('[data-testid="chat-scroll"]').trigger("scroll");
    await flushPromises();
    expect(said(w)).toEqual(["prompt 900", "prompt 901"]);
    // ...and what was let go can be fetched again, from the newest page's own cursor.
    scrollerOf(w).scrollTop = 0;
    Object.defineProperty(scrollerOf(w), "scrollHeight", { configurable: true, get: () => 5000 });
    await w.get('[data-testid="chat-scroll"]').trigger("scroll");
    await flushPromises();
    expect(said(w)).toHaveLength(MANY + 2);
    expect(fetched.mock.calls.filter(([url]) => String(url).includes("before=c900"))).toHaveLength(2);
    w.unmount();
  });

  it("offers its start slot only while the conversation's first turn is on screen", async () => {
    stubPages(() => pageOf([5, 6], "c5"), { c5: pageOf([3, 4], null) });
    const w = mountChat(
      {},
      { start: (slot: { startedAt: number | null }) => `starts ${slot.startedAt === null ? "empty" : new Date(slot.startedAt).toISOString()}` },
    );
    await flushPromises();
    // There is more above: what begins the conversation is not on screen yet.
    expect(w.text()).not.toContain("starts ");
    await scrollToTop(w);
    expect(w.text()).toContain(`starts ${at(3)}`);
    w.unmount();
  });

  it("does not offer its start slot to a conversation whose first turn reports no time", async () => {
    // Cursor and grok report none: when the conversation began is unknown, so nothing can be said
    // to have come before it.
    stubPages(() => ({ view: { status: "ok", turns: [{ at: null, rows: [{ kind: "user", text: "hello" }] }], truncated: false }, older: null }), {});
    const w = mountChat({}, { start: () => "starts here" });
    await flushPromises();
    expect(w.text()).toContain("hello");
    expect(w.text()).not.toContain("starts here");
    w.unmount();
  });

  it("offers its start slot to a conversation in which nothing has been said", async () => {
    stubPages(() => ({ view: { status: "none" }, older: null }), {});
    const w = mountChat({}, { start: (slot: { startedAt: number | null }) => `starts ${slot.startedAt === null ? "empty" : "later"}` });
    await flushPromises();
    expect(w.text()).toContain("starts empty");
    w.unmount();
  });

  it("tells its start slot the conversation is empty until a message is sent", async () => {
    stubPages(() => ({ view: { status: "none" }, older: null }), {});
    const w = mountChat({}, { start: (slot: { empty: boolean }) => (slot.empty ? "nothing yet" : "something sent") });
    await flushPromises();
    expect(w.text()).toContain("nothing yet");
    await w.get('[data-testid="chat-input"]').setValue("hello");
    await w.get('[data-testid="chat-send-btn"]').trigger("click");
    await flushPromises();
    expect(w.text()).toContain("something sent");
    expect(w.text()).not.toContain("nothing yet");
    w.unmount();
  });

  /** The newest page from `newest()`; every page above stays out until `answer` is called. */
  function holdOlderPages(newest: () => unknown) {
    const out: ((payload: unknown) => void)[] = [];
    const held = new Promise((resolve) => out.push((payload) => resolve(answers(payload))));
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const address = String(url);
        if (address.includes("/api/question/")) return Promise.resolve(answers({ question: null }));
        return address.includes("before=") ? held : Promise.resolve(answers(newest()));
      }),
    );
    return { answer: (payload: unknown) => out[0]?.(payload) };
  }

  it("does not put a page above the conversation that replaced the one it was asked for", async () => {
    let newest = pageOf([5, 6], "c5");
    const older = holdOlderPages(() => newest);
    const w = mountChat({ status: "working" });
    await flushPromises();
    await scrollToTop(w); // the page above is asked for and still out
    newest = pageOf([20], null); // /clear: the newest page shares nothing with the one shown
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    older.answer(pageOf([3, 4], null));
    await flushPromises();
    expect(said(w)).toEqual(["prompt 20"]);
    w.unmount();
  });

  it("does not draw turns twice when the newest page widens while the page above is on its way", async () => {
    let newest = pageOf([5, 6], "c5");
    const older = holdOlderPages(() => newest);
    const w = mountChat({ status: "working" });
    await flushPromises();
    await scrollToTop(w); // asks for what is above turn 5
    newest = pageOf([3, 4, 5, 6, 7], "c3"); // the host widened its read
    vi.advanceTimersByTime(FOLLOW_MS);
    await flushPromises();
    older.answer(pageOf([2, 3, 4], "c2")); // the answer to the question that no longer applies
    await flushPromises();
    expect(said(w)).toEqual(["prompt 3", "prompt 4", "prompt 5", "prompt 6", "prompt 7"]);
    w.unmount();
  });
});
