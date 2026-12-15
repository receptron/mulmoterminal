// A link in the conversation pane read as a file the pane can open (#4033 step 3).
import { describe, it, expect } from "vitest";
import { conversationFileLink } from "../../../src/composables/conversationFileLink";

describe("conversationFileLink", () => {
  it.each([
    ["out/clip.mp4", "out/clip.mp4"],
    ["./report.html", "./report.html"],
    ["/repo/out/page.html", "/repo/out/page.html"],
    ["file:///repo/out/page.html", "/repo/out/page.html"],
    ["file://localhost/repo/a.md", "/repo/a.md"],
    ["file:///C:/work/a.png", "C:/work/a.png"],
    ["out/my%20clip.mp4", "out/my clip.mp4"],
    ["notes.md#section", "notes.md"],
    ["page.html?v=2", "page.html"],
  ])("reads %s as the file %s", (href, path) => {
    expect(conversationFileLink(href)).toEqual({ path, location: undefined });
  });

  // A pair that is not a place stays in the path whole; its column is never re-read as a line.
  it("keeps a trailing pair of numbers that is not a place, rather than reading the column as a line", () => {
    expect(conversationFileLink("src/a.ts:0:5")).toEqual({ path: "src/a.ts:0:5", location: undefined });
    expect(conversationFileLink("src/a.ts:12345678:5")).toEqual({ path: "src/a.ts:12345678:5", location: undefined });
  });

  it("takes a line and a column off the end as the place to open at", () => {
    expect(conversationFileLink("/repo/src/a.ts:12")).toEqual({ path: "/repo/src/a.ts", location: { line: 12, col: null } });
    expect(conversationFileLink("src/a.ts:12:5")).toEqual({ path: "src/a.ts", location: { line: 12, col: 5 } });
  });

  it("keeps a colon that is not a place, and a line 0 is not one", () => {
    expect(conversationFileLink("src/a.ts:0")).toEqual({ path: "src/a.ts:0", location: undefined });
    expect(conversationFileLink("C:/work/a.ts")).toEqual({ path: "C:/work/a.ts", location: undefined });
    expect(conversationFileLink("C:/work/a.ts:7")).toEqual({ path: "C:/work/a.ts", location: { line: 7, col: null } });
    expect(conversationFileLink("docs/notes:v2:12")).toEqual({ path: "docs/notes:v2", location: { line: 12, col: null } });
    expect(conversationFileLink("./a.ts:12:0")).toEqual({ path: "./a.ts", location: { line: 12, col: null } });
    expect(conversationFileLink("src/a.ts:12x")).toEqual({ path: "src/a.ts:12x", location: undefined });
  });

  // The reply strip's rule: a bare `word:` opening the href is a scheme, so `tel:12345` is never
  // read as line 12345 of a file named tel. A file at the top writes `./a.ts:12` to be one.
  it("reads a bare name before a colon as a scheme, as the reply strip does", () => {
    expect(conversationFileLink("a.ts:12")).toBeNull();
    expect(conversationFileLink("tel:12345")).toBeNull();
    expect(conversationFileLink("./a.ts:12")).toEqual({ path: "./a.ts", location: { line: 12, col: null } });
  });

  it.each([
    "https://example.com/a.html",
    "http://localhost:3000/x",
    "mailto:a@b.c",
    "#heading",
    "file://server/share/a.md",
    "//example.com/a.html",
    "\\\\server\\share\\a.md",
    "",
    ":12",
  ])("leaves %s as a link, not a file", (href) => {
    expect(conversationFileLink(href)).toBeNull();
  });
});
