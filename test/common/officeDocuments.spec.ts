import { describe, expect, it } from "vitest";
import { chatStartNotes, officeDocumentRows, type OfficeDocumentRow } from "../../common/officeDocuments";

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
