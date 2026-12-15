import { describe, it, expect } from "vitest";
import { PREVIEW_FILE_SCOPE, isLivePreviewFile, liveFileScope } from "../../common/previewFileScope";
import { langKindForFilename } from "../../src/components/cmEditor";
import { HTML_FILE_SCOPE, MARKDOWN_FILE_SCOPE } from "../../common/fileChannel";

describe("isLivePreviewFile", () => {
  it.each([
    "/r/a.png",
    "/r/A.JPG",
    "/r/clip.mp4",
    "/r/clip.webm",
    "/r/song.mp3",
    "/r/a.wav",
    "/r/paper.pdf",
    "/r/chart.svg",
    "/r/t.csv",
    "/r/t.TSV",
    "/r/d.json",
  ])("follows %s", (p) => {
    expect(isLivePreviewFile(p)).toBe(true);
  });

  it.each(["/r/a.ts", "/r/notes.md", "/r/page.html", "/r/Makefile", "/r/book.xlsx", "/r/a.zip", "/r/a.png.bak", ""])("leaves %s alone", (p) => {
    expect(isLivePreviewFile(p)).toBe(false);
  });
});

describe("liveFileScope", () => {
  // The pane opens these as Markdown, so the server must follow them on the Markdown scope.
  it.each(["/r/notes.md", "/r/NOTES.MD", "/r/notes.markdown", "/r/page.mdx"])("puts %s on the markdown scope, as the editor reads it", (p) => {
    expect(langKindForFilename(p)).toBe("markdown");
    expect(liveFileScope(p)).toBe(MARKDOWN_FILE_SCOPE);
  });

  it.each(["/r/page.html", "/r/page.HTM"])("puts %s on the html scope", (p) => {
    expect(liveFileScope(p)).toBe(HTML_FILE_SCOPE);
  });

  it.each(["/r/clip.mp4", "/r/a.png", "/r/paper.pdf", "/r/chart.svg", "/r/t.csv"])("puts %s on the preview scope", (p) => {
    expect(liveFileScope(p)).toBe(PREVIEW_FILE_SCOPE);
  });

  it.each(["/r/a.ts", "/r/Makefile", "/r/book.xlsx", "/r/notes.md.bak", "/r/page.html.orig", ""])("gives %s no scope", (p) => {
    expect(liveFileScope(p)).toBeNull();
  });
});
