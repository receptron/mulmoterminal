// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bindSession,
  changedSinceTurn,
  markTold,
  markToldAt,
  markTurnEnded,
  MAX_VERSIONS,
  noteFromReply,
  recordContent,
  revisedBy,
  tellingFor,
  withNote,
  type DocRecord,
} from "../../../server/office/documentRecord.js";

const doc = (over: Partial<DocRecord> = {}): DocRecord => ({
  id: "d1",
  title: "Plan",
  kind: "document",
  file: "/ws/artifacts/documents/plan.md",
  card: { toolName: "presentDocument", data: {} },
  createdAt: 1,
  versions: [],
  notes: [],
  sessions: [],
  ...over,
});

/** A document its maker `a` has just finished a turn on, at version 1. */
const made = (): DocRecord => markTurnEnded(recordContent(bindSession(doc(), "a", true), "h1", "agent", 10, "a"), "a");

describe("recordContent", () => {
  it("adds a version only when the content changed", () => {
    const first = made();
    expect(first.versions.map((v) => v.n)).toEqual([1]);
    expect(recordContent(first, "h1", "agent", 20)).toBe(first);
    expect(recordContent(first, "h2", "agent", 20).versions.map((v) => [v.n, v.by])).toEqual([
      [1, "agent"],
      [2, "agent"],
    ]);
  });

  it("keeps the user's successive saves as one version", () => {
    const typed = recordContent(recordContent(made(), "u1", "user", 20), "u2", "user", 30);
    expect(typed.versions.map((v) => [v.n, v.by, v.digest, v.at])).toEqual([
      [1, "agent", "h1", 10],
      [2, "user", "u2", 30],
    ]);
  });

  it("forgets a change the user typed back", () => {
    const back = recordContent(recordContent(made(), "u1", "user", 20), "h1", "user", 30);
    expect(back.versions.map((v) => v.n)).toEqual([1]);
    expect(tellingFor(back, "a")).toEqual({ kind: "nothing" });
  });

  it("marks every conversation as waiting to hear of the user's change, from the version before it", () => {
    const changed = recordContent(made(), "u1", "user", 20);
    expect(changed.sessions).toEqual([{ id: "a", seen: 1, base: 1 }]);
    expect(tellingFor(changed, "a")).toEqual({ kind: "userChanged", since: 1 });
  });

  it("keeps only the newest versions", () => {
    let grown = doc();
    for (let n = 0; n < MAX_VERSIONS + 2; n += 1) grown = recordContent(grown, `h${n}`, "agent", n);
    expect(grown.versions).toHaveLength(MAX_VERSIONS);
    expect(grown.versions.map((v) => v.n).slice(0, 2)).toEqual([3, 4]);
  });

  // Folded into a version the conversation had already been told of, the second edit was never told.
  it("starts a new version for an edit that follows one a conversation has been told of", () => {
    const told = markTold(recordContent(made(), "u1", "user", 20), "a");
    const answered = markTurnEnded(told, "a");
    const again = recordContent(answered, "u2", "user", 40);
    expect(again.versions.map((v) => [v.n, v.by, v.digest])).toEqual([
      [1, "agent", "h1"],
      [2, "user", "u1"],
      [3, "user", "u2"],
    ]);
    expect(tellingFor(again, "a")).toEqual({ kind: "userChanged", since: 2 });
  });

  it("does not undo a version a conversation has been told of when the user types back", () => {
    const told = markTold(recordContent(made(), "u1", "user", 20), "a");
    const back = recordContent(told, "h1", "user", 40);
    expect(back.versions.map((v) => v.n)).toEqual([1, 2, 3]);
    expect(tellingFor(back, "a")).toEqual({ kind: "userChanged", since: 2 });
  });
});

describe("what a conversation is told", () => {
  it("introduces the document to a conversation opened from it, once", () => {
    const opened = bindSession(made(), "b", false);
    expect(tellingFor(opened, "b")).toEqual({ kind: "introduce" });
    expect(tellingFor(markTold(opened, "b"), "b")).toEqual({ kind: "nothing" });
  });

  it("tells the conversation that made it nothing", () => {
    expect(tellingFor(made(), "a")).toEqual({ kind: "nothing" });
  });

  it("keeps a change the user made while the turn ran pending past the turn's end", () => {
    const during = recordContent(recordContent(made(), "u1", "user", 20), "h2", "agent", 30, "a");
    const ended = markTurnEnded(during, "a");
    expect(tellingFor(ended, "a")).toEqual({ kind: "userChanged", since: 1 });
    expect(tellingFor(markTold(ended, "a"), "a")).toEqual({ kind: "nothing" });
  });

  it("tells a conversation of a change another one made", () => {
    const two = markTold(bindSession(made(), "b", false), "b");
    const changed = markTurnEnded(recordContent(two, "h2", "agent", 30, "a"), "a");
    expect(tellingFor(changed, "a")).toEqual({ kind: "nothing" });
    expect(tellingFor(changed, "b")).toEqual({ kind: "changedElsewhere", since: 1 });
  });

  it("keeps an edit made after the version a conversation was told of as still to be told", () => {
    const edited = recordContent(made(), "u1", "user", 20);
    const again = recordContent(markTold(edited, "a"), "u2", "user", 30);
    // Told of version 2 only now, though version 3 was already there.
    expect(tellingFor(markToldAt(again, "a", 2, "u1"), "a")).toEqual({ kind: "userChanged", since: 2 });
    expect(tellingFor(markToldAt(again, "a", 3, "u2"), "a")).toEqual({ kind: "nothing" });
  });

  it("marks nothing when the version told of has since been saved over", () => {
    const edited = recordContent(made(), "u1", "user", 20);
    const savedOver = recordContent(edited, "u2", "user", 30);
    expect(savedOver.versions.map((v) => v.n)).toEqual([1, 2]);
    expect(tellingFor(markToldAt(savedOver, "a", 2, "u1"), "a")).toEqual({ kind: "userChanged", since: 1 });
  });

  // Overlapping turns: b only answered a question while a rewrote the document.
  it("does not count another conversation's version as seen when a turn ends", () => {
    const two = markTold(bindSession(made(), "b", false), "b");
    const byA = recordContent(two, "h2", "agent", 30, "a");
    const bEnded = markTurnEnded(byA, "b");
    expect(tellingFor(bEnded, "b")).toEqual({ kind: "changedElsewhere", since: 1 });
    expect(changedSinceTurn(byA, "b")).toBe(false);
    expect(changedSinceTurn(byA, "a")).toBe(true);
  });

  it("counts a conversation's own versions as seen up to the first one that is not its own", () => {
    const two = markTold(bindSession(made(), "b", false), "b");
    const mixed = recordContent(recordContent(recordContent(two, "h2", "agent", 30, "b"), "h3", "agent", 40, "a"), "h4", "agent", 50, "b");
    expect(tellingFor(markTurnEnded(mixed, "b"), "b")).toEqual({ kind: "changedElsewhere", since: 2 });
  });

  it("does not count an unintroduced conversation's turn end as having seen the document", () => {
    const opened = bindSession(made(), "b", false);
    expect(tellingFor(markTurnEnded(opened, "b"), "b")).toEqual({ kind: "introduce" });
  });
});

describe("changedSinceTurn", () => {
  it("is true for the turn that made the document, until that turn ends", () => {
    const making = recordContent(bindSession(doc(), "a", true), "h1", "agent", 10, "a");
    expect(changedSinceTurn(making, "a")).toBe(true);
    expect(changedSinceTurn(markTurnEnded(making, "a"), "a")).toBe(false);
  });

  it("is false for a conversation that has not been told about the document", () => {
    expect(changedSinceTurn(bindSession(made(), "b", false), "b")).toBe(false);
  });
});

describe("notes", () => {
  it("keeps one note per conversation, newest first", () => {
    const noted = withNote(withNote(withNote(doc(), "a", "first", 1), "b", "second", 2), "a", "third", 3);
    expect(noted.notes.map((note) => [note.session, note.text])).toEqual([
      ["a", "third"],
      ["b", "second"],
    ]);
  });

  it("takes the closing summary after the last rule as a note on the whole conversation", () => {
    expect(noteFromReply("Did it.\n\n---\n**Request**: a plan\n**Done**: wrote it")).toEqual({
      text: "**Request**: a plan\n**Done**: wrote it",
      wholeConversation: true,
    });
  });

  it("takes a reply with no rule as this turn's only", () => {
    expect(noteFromReply("  Section 3 says X.  ")).toEqual({ text: "Section 3 says X.", wholeConversation: false });
  });
});

describe("revisedBy", () => {
  it("finds the document a conversation is revising by kind and title, whatever the case", () => {
    const docs = [made()];
    expect(revisedBy(docs, "a", "document", " plan ")?.id).toBe("d1");
    expect(revisedBy(docs, "a", "spreadsheet", "Plan")).toBeNull();
    expect(revisedBy(docs, "other", "document", "Plan")).toBeNull();
    expect(revisedBy(docs, "a", "document", "Budget")).toBeNull();
  });
});
