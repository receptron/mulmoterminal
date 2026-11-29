import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { turn, page, stubFetch, mountChat, restoreChatMocks, useChatClock } from "./chatViewHarness";

// What the chat shows of a message the user just sent, and where the keyboard goes when the view
// comes up (#3626). The rules are in chatPending.ts and chatFocus.ts; these pin that the view
// follows them.

beforeEach(useChatClock);
afterEach(restoreChatMocks);

const echoes = (w: VueWrapper): string[] => w.findAll('[data-testid="chat-pending"]').map((el) => el.text());

async function sendText(w: VueWrapper, text: string): Promise<void> {
  await w.get('[data-testid="chat-input"]').setValue(text);
  await w.get('[data-testid="chat-send-btn"]').trigger("click");
  await flushPromises();
}

const POLL_MS = 1600;

describe("ChatView pending echo", () => {
  it("keeps a message sent mid-turn while the transcript moves on without it", async () => {
    let turns: unknown[] = [turn({ kind: "user", text: "start" })];
    stubFetch(() => page(turns));
    const w = mountChat({ status: "working" });
    await flushPromises();
    await sendText(w, "also this");
    // Claude absorbs a mid-turn prompt: the transcript grows, but no user row says it.
    turns = [turn({ kind: "user", text: "start" }, { kind: "assistant", text: "still going" })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("still going");
    expect(echoes(w)).toEqual(["also this"]);
    // The turn ending is the last word: nothing will bring a row for it after that.
    await w.setProps({ status: "done" });
    await flushPromises();
    expect(echoes(w)).toEqual([]);
    w.unmount();
  });

  it("shows several queued messages, and drops each only when its own row arrives", async () => {
    let turns: unknown[] = [turn({ kind: "user", text: "ok" })];
    stubFetch(() => page(turns));
    const w = mountChat({ status: "working" });
    await flushPromises();
    await sendText(w, "ok");
    await sendText(w, "next");
    expect(echoes(w)).toEqual(["ok", "next"]);
    // The earlier "ok" was already there: only a NEW one is this message's row.
    turns = [turn({ kind: "user", text: "ok" }, { kind: "assistant", text: "a" }), turn({ kind: "user", text: "next" })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(echoes(w)).toEqual(["ok"]);
    turns = [...turns, turn({ kind: "user", text: "ok" })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(echoes(w)).toEqual([]);
    expect(w.findAll('[data-testid="chat-user"]').map((el) => el.text())).toEqual(["ok", "next", "ok"]);
    w.unmount();
  });
});

describe("ChatView focus on mount", () => {
  it("leaves the keyboard where it is for a mount nobody asked for", async () => {
    stubFetch(() => page([]));
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();
    const w = mountChat();
    await flushPromises();
    expect(document.activeElement).toBe(elsewhere);
    w.unmount();
    elsewhere.remove();
  });

  it("takes the keyboard when told the mount is one the user asked for", async () => {
    stubFetch(() => page([]));
    const w = mountChat({ focusOnMount: true });
    await flushPromises();
    expect(document.activeElement).toBe(w.get('[data-testid="chat-input"]').element);
    w.unmount();
  });
});
