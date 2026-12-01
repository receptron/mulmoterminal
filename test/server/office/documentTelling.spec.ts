// @vitest-environment node
import { describe, expect, it } from "vitest";
import { changedLines, changeSummary, DIFF_MAX_CHARS, introduceOpened, tellUserChanged } from "../../../server/office/documentTelling.js";
import type { DocRecord } from "../../../server/office/documentRecord.js";

const doc: DocRecord = {
  id: "d1",
  title: "Plan",
  kind: "document",
  file: "/ws/artifacts/documents/plan.md",
  card: { toolName: "presentDocument", data: {} },
  createdAt: 1,
  versions: [],
  notes: [
    { session: "a", at: Date.UTC(2026, 10, 30), text: "Wrote the plan." },
    { session: "b", at: Date.UTC(2026, 10, 29), text: "Own note." },
  ],
  sessions: [],
};

describe("changedLines", () => {
  it("lists removed and added lines with their own line numbers", () => {
    expect(changedLines(["a", "b", "c"], ["a", "B", "c", "d"])).toEqual(["-2: b", "+2: B", "+4: d"]);
  });

  it("is empty for the same text", () => {
    expect(changedLines(["a"], ["a"])).toEqual([]);
  });

  it("does not compare a text too long for it", () => {
    const long = Array.from({ length: 2000 }, (_, n) => String(n));
    expect(changedLines(long, ["x"])).toBeNull();
  });
});

describe("changeSummary", () => {
  it("lays JSON out before comparing, so a one-line file shows the cell that changed", () => {
    const before = JSON.stringify([{ name: "S", data: [["a", 1]] }]);
    const after = JSON.stringify([{ name: "S", data: [["a", 2]] }]);
    const summary = changeSummary(before, after, "/ws/x.json") ?? "";
    expect(summary).toContain("1");
    expect(summary).toContain("2");
    expect(summary.split("\n")).toHaveLength(2);
  });

  it("is null when there is nothing to compare or too much to show", () => {
    expect(changeSummary(null, "a", "/x.md")).toBeNull();
    expect(changeSummary("a", "a", "/x.md")).toBeNull();
    const big = Array.from({ length: 400 }, (_, n) => `line ${n} ${"x".repeat(20)}`).join("\n");
    expect(big.length).toBeGreaterThan(DIFF_MAX_CHARS);
    expect(changeSummary("", big, "/x.md")).toBeNull();
  });
});

describe("the words the agent reads", () => {
  it("introduces the document with its file and the other conversations' notes, not its own", () => {
    const text = introduceOpened({ doc, sessionId: "b", previousFile: "/home/versions/1.md", change: null });
    expect(text).toContain('the document "Plan"');
    expect(text).toContain("File: /ws/artifacts/documents/plan.md");
    expect(text).toContain("[2026-11-30]\nWrote the plan.");
    expect(text).not.toContain("Own note.");
    expect(text).toContain("/home/versions/1.md");
  });

  it("shows the user's change when it is small, and points at the earlier version when it is not", () => {
    const small = tellUserChanged({ doc, sessionId: "a", previousFile: "/v/1.md", change: "-2: b\n+2: B" });
    expect(small).toContain("the user edited");
    expect(small).toContain("-2: b\n+2: B");
    const large = tellUserChanged({ doc, sessionId: "a", previousFile: "/v/1.md", change: null });
    expect(large).toContain("/v/1.md");
    const unknown = tellUserChanged({ doc, sessionId: "a", previousFile: null, change: null });
    expect(unknown).toContain("Read the file again");
  });
});
