import { describe, it, expect, vi, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import OfficeChatStart from "../../../src/components/OfficeChatStart.vue";
import { officeDocumentsChanged } from "../../../src/composables/officeChatStart";

// The top of an office conversation about a document: the note kept about the conversation before
// it, so a document opened the next day is not beside an empty chat.

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NOTE_AT = Date.parse("2026-12-01T21:04:00.000Z");
const row = (sessions: string[]) => ({
  id: "d1",
  title: "Plan",
  kind: "document",
  updatedAt: NOTE_AT,
  versions: 1,
  note: "**Done**: the outline",
  notes: [{ session: "made", at: NOTE_AT, text: "**Done**: the outline" }],
  sessions,
});
const answering = (documents: () => unknown[]) => {
  const fn = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ documents: documents() }) }));
  vi.stubGlobal("fetch", fn);
  return fn;
};
const mountStart = (props: { sessionId: string | null; startedAt: number | null }) => mount(OfficeChatStart, { props });
const cards = (w: ReturnType<typeof mountStart>) => w.findAll('[data-testid="office-chat-start"]');

describe("OfficeChatStart", () => {
  it("shows a new conversation the note of the one before it, with the document's name", async () => {
    answering(() => [row(["new", "made"])]);
    const w = mountStart({ sessionId: "new", startedAt: null });
    await flushPromises();
    expect(cards(w)).toHaveLength(1);
    expect(cards(w)[0]?.text()).toContain('From the last conversation about "Plan"');
    expect(cards(w)[0]?.text()).toContain("the outline");
    w.unmount();
  });

  it("draws nothing for the conversation the note is about, or one about no document", async () => {
    answering(() => [row(["new", "made"])]);
    const made = mountStart({ sessionId: "made", startedAt: null });
    const other = mountStart({ sessionId: "elsewhere", startedAt: null });
    await flushPromises();
    expect(cards(made)).toHaveLength(0);
    expect(cards(other)).toHaveLength(0);
    made.unmount();
    other.unmount();
  });

  it("reads again once the conversation has been made about a document", async () => {
    // The chat comes up before the document is opened in it.
    let sessions = ["made"];
    const fetched = answering(() => [row(sessions)]);
    const w = mountStart({ sessionId: "new", startedAt: null });
    await flushPromises();
    expect(cards(w)).toHaveLength(0);
    sessions = ["new", "made"];
    officeDocumentsChanged();
    await flushPromises();
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(cards(w)).toHaveLength(1);
    w.unmount();
  });

  it("draws nothing, and no error, when the documents cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    const w = mountStart({ sessionId: "new", startedAt: null });
    await flushPromises();
    expect(cards(w)).toHaveLength(0);
    w.unmount();
  });
});
