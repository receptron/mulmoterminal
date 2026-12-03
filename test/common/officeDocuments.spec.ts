import { describe, expect, it } from "vitest";
import {
  OFFICE_CONVERSATION_IDLE_MS,
  OFFICE_CONVERSATION_MAX_BYTES,
  officeConversationClosed,
  officeConversations,
  officeConversationsOf,
  chatStartNotes,
  officeDocumentRows,
  type OfficeDocumentRow,
} from "../../common/officeDocuments";

const row = { id: "d1", title: "Plan", kind: "document", updatedAt: 5, versions: 2, note: "n", notes: [{ session: "a", at: 4, text: "n" }], sessions: ["a"] };

describe("officeDocumentRows", () => {
  it("reads the rows of a list answer", () => {
    expect(officeDocumentRows({ documents: [row] })).toEqual([row]);
  });

  it("drops what is not a row, and fills what a row may leave out", () => {
    const bare = { id: "d2", title: "T", kind: "slides", updatedAt: 1, versions: 1 };
    expect(officeDocumentRows({ documents: [null, { ...row, kind: "chart" }, { ...row, id: 3 }, bare, { ...row, sessions: ["a", 1] }] })).toEqual([
      { ...bare, note: null, notes: [], sessions: [] },
      row,
    ]);
  });

  it("keeps the notes that are notes, and none from a server that does not send them", () => {
    const mixed = { ...row, notes: [{ session: "a", at: 4, text: "kept" }, { session: "b", at: "4", text: "no time" }, null] };
    expect(officeDocumentRows({ documents: [mixed] })[0]?.notes).toEqual([{ session: "a", at: 4, text: "kept" }]);
    const older = { id: "d1", title: "Plan", kind: "document", updatedAt: 5, versions: 2, note: "n", sessions: ["a"] };
    expect(officeDocumentRows({ documents: [older] })[0]?.notes).toEqual([]);
  });

  it("is empty for an answer with no list", () => {
    expect(officeDocumentRows(null)).toEqual([]);
    expect(officeDocumentRows({ documents: "x" })).toEqual([]);
  });
});

describe("chatStartNotes", () => {
  const doc = (over: Partial<OfficeDocumentRow>): OfficeDocumentRow => ({
    id: "d1",
    title: "Plan",
    kind: "document",
    updatedAt: 50,
    versions: 1,
    note: null,
    notes: [],
    sessions: [],
    ...over,
  });
  const made = { session: "made", at: 10, text: "what the first conversation ended with" };
  const later = { session: "later", at: 30, text: "what a later one ended with" };

  it("gives a new conversation the newest note of another conversation about its document", () => {
    const rows = [doc({ sessions: ["new", "later", "made"], notes: [later, made] })];
    expect(chatStartNotes(rows, "new", null)).toEqual([{ id: "d1", title: "Plan", kind: "document", note: later }]);
  });

  it("never hands a conversation its own note", () => {
    const rows = [doc({ sessions: ["later", "made"], notes: [later, made] })];
    expect(chatStartNotes(rows, "later", null).map((start) => start.note)).toEqual([made]);
    expect(chatStartNotes([doc({ sessions: ["made"], notes: [made] })], "made", null)).toEqual([]);
  });

  it("leaves out a note written after the conversation began: that is about a later one", () => {
    const rows = [doc({ sessions: ["later", "made"], notes: [later, made] })];
    // The conversation that made the document began at 5, before either note.
    expect(chatStartNotes(rows, "made", 5)).toEqual([]);
    // One that began at 20 follows the first and precedes the later one.
    expect(chatStartNotes([doc({ sessions: ["mid", "later", "made"], notes: [later, made] })], "mid", 20).map((start) => start.note)).toEqual([made]);
  });

  it("says nothing for a conversation about no document, and one entry per document it is about", () => {
    const rows = [
      doc({ sessions: ["new", "made"], notes: [made] }),
      doc({ id: "d2", title: "Budget", kind: "spreadsheet", sessions: ["new", "made"], notes: [made] }),
    ];
    expect(chatStartNotes(rows, "elsewhere", null)).toEqual([]);
    expect(chatStartNotes(rows, "new", null).map((start) => start.title)).toEqual(["Plan", "Budget"]);
  });
});

describe("closing a conversation about a document", () => {
  const NOW = 100 * OFFICE_CONVERSATION_IDLE_MS;
  const fresh = { at: NOW - 1000, bytes: 1000 };
  const stale = { at: NOW - OFFICE_CONVERSATION_IDLE_MS - 1, bytes: 1000 };
  const large = { at: NOW - 1000, bytes: OFFICE_CONVERSATION_MAX_BYTES + 1 };

  it("closes one nothing was written in for too long, and one that has grown too large", () => {
    expect(officeConversationClosed(fresh, false, NOW)).toBe(false);
    expect(officeConversationClosed(stale, false, NOW)).toBe(true);
    expect(officeConversationClosed(large, false, NOW)).toBe(true);
    expect(officeConversationClosed({ at: NOW - OFFICE_CONVERSATION_IDLE_MS, bytes: OFFICE_CONVERSATION_MAX_BYTES }, false, NOW)).toBe(false);
  });

  it("never closes one in the middle of a turn", () => {
    expect(officeConversationClosed(large, true, NOW)).toBe(false);
    expect(officeConversationClosed(stale, true, NOW)).toBe(false);
  });

  it("goes back to the newest written conversation that is not closed", () => {
    const facts: Record<string, typeof fresh | null> = { empty: null, big: large, recent: fresh, old: stale };
    const about = officeConversations(
      ["empty", "big", "recent", "old"],
      (id) => facts[id] ?? null,
      () => false,
      NOW,
    );
    // One nothing was said in is neither gone back to nor closed.
    expect(about).toEqual({ open: "recent", closed: ["big", "old"] });
  });

  it("goes back to none when every written one is closed", () => {
    expect(
      officeConversations(
        ["old"],
        () => stale,
        () => false,
        NOW,
      ),
    ).toEqual({ open: null, closed: ["old"] });
    expect(
      officeConversations(
        ["old"],
        () => stale,
        () => true,
        NOW,
      ),
    ).toEqual({ open: "old", closed: [] });
  });

  it("reads an answer off the wire, and refuses what is not one", () => {
    expect(officeConversationsOf({ open: "a", closed: ["b", 1] })).toEqual({ open: "a", closed: ["b"] });
    expect(officeConversationsOf({ open: null, closed: [] })).toEqual({ open: null, closed: [] });
    expect(officeConversationsOf({ documents: [] })).toBeNull();
    expect(officeConversationsOf({ open: 1, closed: [] })).toBeNull();
  });
});
