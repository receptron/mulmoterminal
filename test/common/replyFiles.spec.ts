import { describe, it, expect } from "vitest";
import { replyFileCandidates } from "../../common/replyFiles";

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
});
