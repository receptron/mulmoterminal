import { describe, it, expect } from "vitest";
import { replyFileCandidates, replyFilesOf, isNetworkPath, isLocalName, proseWindows, MAX_REPLY_CHARS, PROSE_WINDOW_CHARS } from "../../common/replyFiles";

describe("the files a reply names", () => {
  it("takes markdown link targets, including one with no folder", () => {
    expect(replyFileCandidates("Saved as [the report](report.html) and [clip](out/clip.mp4).")).toEqual(["report.html", "out/clip.mp4"]);
  });

  it("takes paths in the prose, as the terminal links them", () => {
    expect(replyFileCandidates("Wrote `/tmp/out/page.html` and ~/Movies/a.mp4.")).toEqual(["/tmp/out/page.html", "~/Movies/a.mp4"]);
  });

  it("names each file once, in reply order", () => {
    expect(replyFileCandidates("[a](docs/a.md) then docs/a.md again, and b/c.ts")).toEqual(["docs/a.md", "b/c.ts"]);
  });

  it("drops URLs, anchors and mail links but keeps file: links as paths", () => {
    const reply = "[site](https://example.com/a.html) [top](#intro) [mail](mailto:x@y.z) [local](file:///tmp/x/a.html)";
    expect(replyFileCandidates(reply)).toEqual(["/tmp/x/a.html"]);
  });

  it("drops a link's anchor and decodes its spaces", () => {
    expect(replyFileCandidates("[spec](My%20Docs/spec.md#L12)")).toEqual(["My Docs/spec.md"]);
  });

  it("keeps a target that does not decode as it was written", () => {
    expect(replyFileCandidates("[odd](a/100%.md)")).toEqual(["a/100%.md"]);
  });

  it("reads an angle-bracketed target and drops a link title", () => {
    expect(replyFileCandidates('[a](<My Docs/a.md>) and [b](out/b.md "the b")')).toEqual(["My Docs/a.md", "out/b.md"]);
  });

  it("reads a Windows drive path only when asked", () => {
    expect(replyFileCandidates("Saved to C:\\out\\page.html", true)).toEqual(["C:/out/page.html"]);
    expect(replyFileCandidates("[p](C:/out/page.html)")).toEqual(["C:/out/page.html"]);
  });

  it("finds nothing in text naming no file", () => {
    expect(replyFileCandidates("")).toEqual([]);
    expect(replyFileCandidates("Done. 1/2.5 of the work, see https://example.com/a.html")).toEqual([]);
  });

  it("keeps reply order across prose paths and links", () => {
    expect(replyFileCandidates("docs/first.md then [last](last.md), then [mid](a/mid.md) and z/end.ts")).toEqual([
      "docs/first.md",
      "last.md",
      "a/mid.md",
      "z/end.ts",
    ]);
  });

  it("reads parentheses in a destination, bracketed or balanced", () => {
    expect(replyFileCandidates("[a](<out/report (final).html>) [b](out/a(b).md) [c](x/c.md)")).toEqual(["out/report (final).html", "out/a(b).md", "x/c.md"]);
  });

  it("drops a query and a fragment before decoding, so an encoded # stays in the name", () => {
    expect(replyFileCandidates("[a](a%23b.md) [v](out/page.html?v=1) [f](out/doc.md#top)")).toEqual(["a#b.md", "out/page.html", "out/doc.md"]);
  });

  it("reads local file URLs and refuses another host's", () => {
    expect(replyFileCandidates("[l](file://localhost/tmp/a.md) [w](file:///C:/out/page.html) [r](file://server/share/b.md)")).toEqual([
      "/tmp/a.md",
      "C:/out/page.html",
    ]);
  });

  it("never offers a network name, in a link or in prose", () => {
    expect(replyFileCandidates("[a](//example.invalid/share/page.html) [b](\\\\host\\share\\x.html)")).toEqual([]);
    expect(replyFileCandidates("Saved to \\\\host\\share\\page.html", true)).toEqual([]);
    expect(replyFileCandidates("Saved to //host/share/page.html")).toEqual([]);
  });

  it("reads a link that never closes as prose", () => {
    expect(replyFileCandidates("[a](out/a.md and more")).toEqual(["out/a.md"]);
    expect(replyFileCandidates("[a](<out/a b.md")).toEqual([]);
  });

  it("reads only the head of a reply past its cap", () => {
    const filler = "x ".repeat(MAX_REPLY_CHARS / 2);
    expect(replyFileCandidates(`[a](early.md) ${filler} [b](late.md)`)).toEqual(["early.md"]);
  });

  it("reads links as the renderer does: a title, a nested bracket, a link across lines", () => {
    expect(replyFileCandidates('[a](report.html "see [b](b.md)")')).toEqual(["report.html"]);
    expect(replyFileCandidates("[a](<out/[v1](draft).md>)")).toEqual(["out/[v1](draft).md"]);
    expect(replyFileCandidates('[a](\nout/a.md\n"a title\nwith docs/b.md"\n)')).toEqual(["out/a.md"]);
    expect(replyFileCandidates("[a](a\\)b.md) [b]( b.md ) ](c.md)")).toEqual(["a)b.md", "b.md"]);
  });

  it("takes an image's file and keeps prose split by an escape whole", () => {
    expect(replyFileCandidates("![chart](out/chart.png) and out/a\\_b.md")).toEqual(["out/chart.png", "out/a_b.md"]);
  });

  it("keeps a code span's backticks, so a name with a space reads whole", () => {
    expect(replyFileCandidates("Wrote `/tmp/My Docs/a.md`.")).toEqual(["/tmp/My Docs/a.md"]);
  });

  it("takes an image inside a link as well as the link", () => {
    expect(replyFileCandidates("[![chart](out/chart.png)](report.html)")).toEqual(["report.html", "out/chart.png"]);
  });

  it("reads paths in code, in a list and in a table", () => {
    const reply = "- see `src/a.ts`\n\n| f |\n|---|\n| docs/b.md |\n\n```\nwrote out/c.json\n```";
    expect(replyFileCandidates(reply)).toEqual(["src/a.ts", "docs/b.md", "out/c.json"]);
  });

  // The reply is read on the server's one event loop, so a reply built to be slow must not stall every
  // terminal. At the cap a quadratic scan takes seconds; this one, milliseconds — room for a loaded runner.
  const HOSTILE_BUDGET_MS = 3000;
  const SPARSE_TABLE_SIDE = 4000;
  const sparseTable = (): string =>
    ["|" + "a|".repeat(SPARSE_TABLE_SIDE), "|" + "-|".repeat(SPARSE_TABLE_SIDE), ...Array.from({ length: SPARSE_TABLE_SIDE }, () => "|x|")].join("\n");
  it.each<[string, boolean]>([
    ["](", false],
    ["\\](", false],
    ["[a](", false],
    ["](a\\(", false],
    ['](a "', false],
    ["C:/a.md ", true],
    ['"/a b/c.md" ', false],
    ["`a.md` ", false],
    ["*_", false],
    ["sparse table", false],
  ])("reads %j repeated to the cap in bounded time (windows: %s)", (unit, windows) => {
    const reply = unit === "sparse table" ? sparseTable() : unit.repeat(Math.ceil(MAX_REPLY_CHARS / unit.length) * 2);
    const started = performance.now();
    replyFileCandidates(reply, windows);
    expect(performance.now() - started).toBeLessThan(HOSTILE_BUDGET_MS);
  });
});

describe("the answer's files", () => {
  it("keeps only strings, and nothing from a malformed answer", () => {
    expect(replyFilesOf({ files: ["/a.md", 7, null, { path: "/x" }] })).toEqual(["/a.md"]);
    expect(replyFilesOf(null)).toEqual([]);
    expect(replyFilesOf({ files: "nope" })).toEqual([]);
  });
});

describe("a network name", () => {
  it.each([
    ["\\\\host\\share\\a.md", true],
    ["//host/share/a.md", true],
    ["\\\\?\\C:\\a.md", true],
    ["/tmp/a.md", false],
    ["C:\\out\\a.md", false],
  ])("%s -> %s", (name, network) => {
    expect(isNetworkPath(name)).toBe(network);
  });
});

describe("the names that are looked up at all", () => {
  it.each<[string, boolean, boolean]>([
    ["out/a.md", false, true],
    ["a.md", false, true],
    ["~/a.md", false, true],
    ["/tmp/a.md", false, true],
    ["//host/share/a.md", false, false],
    ["\\\\host\\share\\a.md", false, false],
    ["\\a.md", false, false],
    ["out\\a.md", true, true],
    ["C:\\out\\a.md", true, true],
    ["C:/out/a.md", true, true],
    ["~\\a.md", true, true],
    ["C:out\\a.md", true, false],
    ["\\out\\a.md", true, false],
    ["/out/a.md", true, false],
    ["\\\\?\\C:\\a.md", true, false],
    ["\\\\host\\share\\a.md", true, false],
    ["a\\..\\other.md", false, false],
    ["~\\a.md", false, false],
    ["NUL.txt", true, false],
    ["C:/dir/CON.md", true, false],
    ["aux", true, false],
    ["out\\com1", true, false],
    ["out\\lpt\u00b9.log", true, false],
    ["conout$", true, false],
    ["C:\\a.md:stream", true, false],
    ["console.md", true, true],
    ["nul", false, true],
  ])("%s (windows: %s) -> %s", (name, windows, local) => {
    expect(isLocalName(name, windows)).toBe(local);
  });

  it("cuts prose into windows at whitespace, and a run with none at the window", () => {
    const words = "word ".repeat(PROSE_WINDOW_CHARS);
    const windows = proseWindows(words);
    expect(windows.join("")).toBe(words);
    expect(windows.every((window) => window.length <= PROSE_WINDOW_CHARS && window.endsWith(" "))).toBe(true);
    const solid = "a".repeat(PROSE_WINDOW_CHARS * 2 + 1);
    expect(proseWindows(solid).map((window) => window.length)).toEqual([PROSE_WINDOW_CHARS, PROSE_WINDOW_CHARS, 1]);
    expect(proseWindows("")).toEqual([]);
  });

  it("refuses device names and backslash names before anything is looked up", () => {
    expect(replyFileCandidates("[a](NUL.txt) [b](C:/dir/CON.md) [c](aux) [d](out/ok.md)", true)).toEqual(["out/ok.md"]);
    expect(replyFileCandidates("[a](a%5C..%5Cother.md) [b](ok.md)")).toEqual(["ok.md"]);
  });

  it("reads no file out of a link's title", () => {
    expect(replyFileCandidates('[x](out/a.md "a ) docs/z.md")')).toEqual(["out/a.md"]);
  });

  it("checks a link's name after decoding it", () => {
    expect(replyFileCandidates("[a](%2F%2Fhost/share/a.md) [b](%5C%5Chost/b.md) [c](%5Cc.md)")).toEqual([]);
    expect(replyFileCandidates("[a](%2F%2Fhost/share/a.md)", true)).toEqual([]);
  });
});
