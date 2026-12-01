import { describe, expect, it } from "vitest";
import { officeDocumentRows } from "../../common/officeDocuments";

const row = { id: "d1", title: "Plan", kind: "document", updatedAt: 5, versions: 2, note: "n", sessions: ["a"] };

describe("officeDocumentRows", () => {
  it("reads the rows of a list answer", () => {
    expect(officeDocumentRows({ documents: [row] })).toEqual([row]);
  });

  it("drops what is not a row, and fills what a row may leave out", () => {
    const bare = { id: "d2", title: "T", kind: "slides", updatedAt: 1, versions: 1 };
    expect(officeDocumentRows({ documents: [null, { ...row, kind: "chart" }, { ...row, id: 3 }, bare, { ...row, sessions: ["a", 1] }] })).toEqual([
      { ...bare, note: null, sessions: [] },
      row,
    ]);
  });

  it("is empty for an answer with no list", () => {
    expect(officeDocumentRows(null)).toEqual([]);
    expect(officeDocumentRows({ documents: "x" })).toEqual([]);
  });
});
