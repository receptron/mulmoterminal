// Which conversations get a document tab, in what order, and which document names each.
import { describe, expect, it } from "vitest";
import { officeDocumentTabs, shownAfterClosing, tabDocument, type OpenedIn } from "../../../src/components/officeDocumentTabs";
import type { Cell } from "../../../src/components/gridTabs";
import type { OfficeDocumentRow } from "../../../common/officeDocuments";

const WORKSPACE = "/home/me/mulmoclaude";
const cell = (uid: number, session: string | null, extra: Partial<Cell> = {}): Cell => ({ uid, id: `c${uid}`, session, cwd: WORKSPACE, ...extra });
const doc = (id: string, sessions: string[], updatedAt = 1, kind: OfficeDocumentRow["kind"] = "document"): OfficeDocumentRow => ({
  id,
  title: `Title ${id}`,
  kind,
  updatedAt,
  versions: 1,
  note: null,
  notes: [],
  sessions,
});
const NONE: OpenedIn = new Map();
const opened = (entries: [string, [string, number][]][]): OpenedIn => new Map(entries.map(([session, docs]) => [session, new Map(docs)]));
const uids = (cells: Cell[], docs: OfficeDocumentRow[], openedIn = NONE): number[] =>
  officeDocumentTabs(cells, WORKSPACE, docs, openedIn).map((tab) => tab.uid);

describe("officeDocumentTabs", () => {
  it("gives a tab to each office conversation about a document, in grid order, named after it", () => {
    const tabs = officeDocumentTabs([cell(2, "s2"), cell(1, "s1")], WORKSPACE, [doc("a", ["s1"]), doc("b", ["s2"], 1, "spreadsheet")], NONE);
    expect(tabs).toEqual([
      { uid: 2, session: "s2", documentId: "b", title: "Title b", kind: "spreadsheet" },
      { uid: 1, session: "s1", documentId: "a", title: "Title a", kind: "document" },
    ]);
  });

  it("gives no tab to a conversation about no document", () => {
    expect(uids([cell(1, "s1"), cell(2, "plain")], [doc("a", ["s1"])])).toEqual([1]);
  });

  it("gives no tab to a cell without a session yet", () => {
    expect(uids([cell(1, null)], [doc("a", ["s1"])])).toEqual([]);
  });

  it("gives no tab to a cell that is not an office conversation", () => {
    const cells = [
      cell(1, "elsewhere", { cwd: "/other" }),
      cell(2, "codex", { agent: "codex" }),
      cell(3, "remote", { remoteHost: "box" }),
      cell(4, "custom", { customAgent: "mine" }),
    ];
    expect(uids(cells, [doc("a", ["elsewhere", "codex", "remote", "custom"])])).toEqual([]);
  });

  it("is empty with no cells, no documents, or both", () => {
    expect(uids([], [doc("a", ["s1"])])).toEqual([]);
    expect(uids([cell(1, "s1")], [])).toEqual([]);
    expect(uids([], [])).toEqual([]);
  });

  // A remote terminal can carry the same session id as a local conversation; it is still a terminal.
  it("gives no tab to a remote cell sharing a local conversation's session id", () => {
    expect(uids([cell(1, "s1"), cell(2, "s1", { remoteHost: "box" }), cell(3, "s3")], [doc("a", ["s1", "s3"])])).toEqual([1, 3]);
  });

  it("gives a conversation about several documents one tab", () => {
    expect(uids([cell(1, "s1")], [doc("a", ["s1"]), doc("b", ["s1"])])).toEqual([1]);
  });
});

describe("tabDocument", () => {
  it("names the tab after the document that changed last, when nothing was opened on this page", () => {
    expect(tabDocument([doc("old", ["s1"], 10), doc("new", ["s1"], 20)], "s1", NONE)?.id).toBe("new");
  });

  it("prefers the document the user opened after the other one changed", () => {
    const docs = [doc("a", ["s1"], 10), doc("b", ["s1"], 20)];
    expect(tabDocument(docs, "s1", opened([["s1", [["a", 30]]]]))?.id).toBe("a");
  });

  it("goes back to a document that changed after the user opened another", () => {
    const docs = [doc("a", ["s1"], 10), doc("b", ["s1"], 40)];
    expect(tabDocument(docs, "s1", opened([["s1", [["a", 30]]]]))?.id).toBe("b");
  });

  it("counts an open only in the conversation it was opened in", () => {
    const docs = [doc("a", ["s1", "s2"], 10), doc("b", ["s1", "s2"], 20)];
    expect(tabDocument(docs, "s1", opened([["s2", [["a", 30]]]]))?.id).toBe("b");
  });

  it("ignores an open of a document the conversation is not about", () => {
    const docs = [doc("a", ["s1"], 10), doc("other", ["s9"], 5)];
    expect(tabDocument(docs, "s1", opened([["s1", [["other", 99]]]]))?.id).toBe("a");
  });

  it("keeps the first in the list on a tie", () => {
    expect(tabDocument([doc("first", ["s1"], 10), doc("second", ["s1"], 10)], "s1", NONE)?.id).toBe("first");
  });

  it("is null for a conversation about no document", () => {
    expect(tabDocument([doc("a", ["s2"])], "s1", NONE)).toBeNull();
    expect(tabDocument([], "s1", NONE)).toBeNull();
  });
});

describe("shownAfterClosing", () => {
  const tabs = [{ uid: 1 }, { uid: 2 }, { uid: 3 }];
  it("shows the tab after the closed one, or the one before when it was the last", () => {
    expect(shownAfterClosing(tabs, [1, 2, 3], 2)).toBe(3);
    expect(shownAfterClosing(tabs, [1, 2, 3], 3)).toBe(2);
  });

  it("falls back to another office conversation, then to nothing", () => {
    expect(shownAfterClosing([{ uid: 1 }], [5, 1], 1)).toBe(5);
    expect(shownAfterClosing([{ uid: 1 }], [1], 1)).toBeNull();
    expect(shownAfterClosing([], [], 1)).toBeNull();
  });

  it("ignores tabs when the closed conversation has none", () => {
    expect(shownAfterClosing(tabs, [4, 1], 4)).toBe(1);
  });
});
