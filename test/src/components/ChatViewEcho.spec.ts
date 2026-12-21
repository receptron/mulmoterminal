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
    // A mid-turn prompt: the transcript grows before any user row says it (and never, for some agents).
    turns = [turn({ kind: "user", text: "start" }, { kind: "assistant", text: "still going" })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("still going");
    expect(echoes(w)).toEqual(["also this"]);
    // The turn ending is the last word: a row it was going to get has arrived by then.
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

describe("ChatView pending echo, after a page older than the one before it", () => {
  // Overlapping reads can reach the host in the other order, so a newer-numbered page can be older.
  it("is not retired by a row shown before the send that the older page had taken off screen", async () => {
    const first = {
      at: "2026-11-28T01:00:00.000Z",
      rows: [
        { kind: "user", text: "ok" },
        { kind: "assistant", text: "sure" },
      ],
    };
    const second = (...rows: { kind: string; text: string }[]) => ({ at: "2026-11-28T01:05:00.000Z", rows });
    const newer = [second({ kind: "user", text: "go" }, { kind: "user", text: "ok" })];
    let turns: unknown[] = newer;
    stubFetch(() => page(turns));
    const w = mountChat({ status: "working" });
    await flushPromises();
    turns = [first, second({ kind: "user", text: "go" })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    await sendText(w, "ok");
    turns = newer;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(w.findAll('[data-testid="chat-user"] > p').map((el) => el.text())).toEqual(["go", "ok"]);
    expect(echoes(w)).toEqual(["ok"]);
    w.unmount();
  });
});

describe("ChatView pending echo, against a read already on its way", () => {
  it("is not retired by an older same-text row in a page asked for before the send", async () => {
    let release: (body: unknown) => void = () => {};
    const held = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const answer = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/question/")) return answer({ question: null });
        reads += 1;
        return reads === 1 ? held.then(answer) : answer(page([turn({ kind: "user", text: "ok" }, { kind: "assistant", text: "sure" })]));
      }),
    );
    const w = mountChat({ status: "idle" });
    await flushPromises();
    await sendText(w, "ok");
    release(page([turn({ kind: "user", text: "ok" }, { kind: "assistant", text: "sure" })]));
    await flushPromises();
    expect(w.get('[data-testid="chat-assistant"]').text()).toContain("sure");
    expect(echoes(w)).toEqual(["ok"]);
    w.unmount();
  });
});

describe("ChatView pending echo, across a session switch", () => {
  it("is not held back by the previous session's rows when sent before the new session's first page", async () => {
    const said = page([turn({ kind: "user", text: "ok" })]);
    let release: (body: unknown) => void = () => {};
    const held = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    let secondSessionReads = 0;
    const answer = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/question/")) return answer({ question: null });
        if (!String(url).includes("s2")) return answer(said);
        secondSessionReads += 1;
        return secondSessionReads === 1 ? held.then(answer) : answer(said);
      }),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.setProps({ sessionId: "s2" });
    await flushPromises();
    await sendText(w, "ok");
    release(page([]));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(w.findAll('[data-testid="chat-user"]').map((el) => el.text())).toEqual(["ok"]);
    expect(echoes(w)).toEqual([]);
    w.unmount();
  });

  it("forgets the previous session's rows once the new session's first page is shown", async () => {
    const said = page([turn({ kind: "user", text: "ok" })]);
    let secondSession: unknown = page([]);
    const answer = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/question/")) return answer({ question: null });
        return answer(String(url).includes("s2") ? secondSession : said);
      }),
    );
    const w = mountChat({ status: "working" });
    await flushPromises();
    await w.setProps({ sessionId: "s2" });
    await flushPromises();
    await sendText(w, "ok");
    secondSession = said;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await flushPromises();
    expect(echoes(w)).toEqual([]);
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
