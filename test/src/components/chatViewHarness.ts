import { vi } from "vitest";
import { mount } from "@vue/test-utils";
import ChatView from "../../../src/components/ChatView.vue";

// What the chat view's specs share: a transcript page as the host sends it, a fetch that routes by
// URL, and a mounted view. In one place because the specs are split across two files (the questions
// and dialogs have enough cases of their own to pass the line limit).

export const turn = (...rows: { kind: string; text: string; call?: boolean; interruption?: boolean; omitted?: number; clipped?: boolean }[]) => ({
  at: "2026-11-28T01:00:00.000Z",
  rows,
});
export const page = (turns: unknown[], status = "ok") => ({ view: { status, turns, truncated: false }, older: null });
export const answers = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });

/** Routes by URL: the transcript answers `transcript()` as of the moment it is asked, and the
 *  open-question lookup answers `question`. */
export const stubFetch = (transcript: () => unknown, question: unknown = null) => {
  const fn = vi.fn((url: string) => Promise.resolve(String(url).includes("/api/question/") ? answers({ question }) : answers(transcript())));
  vi.stubGlobal("fetch", fn);
  return fn;
};

/** The answer route, matched by PATH: the chat adds a query naming itself, and a mock matching the
 *  end of the whole URL stopped matching without any test noticing (Codex round 1). */
export const isAnswerUrl = (url: unknown): boolean => (String(url).split("?")[0] ?? "").endsWith("/answer");

export const mountChat = (props: Record<string, unknown> = {}, slots: Record<string, (slot: never) => string> = {}, attachTo: HTMLElement = document.body) =>
  mount(ChatView, {
    props: { sessionId: "s1", cwd: "/repo", status: "idle", send: async () => "sent" as const, interrupt: async () => true, ...props },
    slots,
    attachTo,
  });

/** Fake timers, moved off zero: the faked clock starts there, which the IME guard reads as "a
 *  composition ended just now" (useImeAwareEnter.ts measures from its last `compositionend`, and
 *  none is also zero). */
export function useChatClock(): void {
  vi.useFakeTimers();
  vi.advanceTimersByTime(1000);
}

export function restoreChatMocks(): void {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

/** An open AskUserQuestion with one option, as the host describes it. */
export const asking = (toolUseId: string, label: string) => ({
  sessionId: "s1",
  toolUseId,
  questions: [{ question: "Which?", multiSelect: false, options: [{ label }] }],
});
