import { describe, it, expect } from "vitest";
import { fileMediaKind, filePreviewKind, previewFollowsAppTheme } from "../../../src/components/filePreviewKind";

// #2269. What the pane shows a file as, besides its text.
describe("filePreviewKind", () => {
  it.each([
    ["notes.md", "markdown"],
    ["README.MARKDOWN", "markdown"],
    ["report.html", "html"],
    ["page.HTM", "html"],
    ["chart.svg", "svg"],
    ["rows.csv", "table"],
    ["rows.tsv", "table"],
    ["ROWS.CSV", "table"],
    ["data.json", "json"],
    ["DATA.JSON", "json"],
  ])("previews %s as %s", (name, kind) => {
    expect(filePreviewKind(name)).toBe(kind);
  });

  it.each([["index.ts"], ["chart.png"], ["data.json.bak"], ["notes.txt"], ["html"], ["rows.csv.bak"], ["csv"], [""]])("gives %j no Preview", (name) => {
    expect(filePreviewKind(name)).toBeNull();
  });
});

// #3933. A gatecrasher policy is told apart by its folder, so only the path can say so.
describe("filePreviewKind — a gatecrasher policy", () => {
  it.each([[".gatecrasher/policy.json"], ["app/.gatecrasher/policy.json"], ["/Users/me/shop/.gatecrasher/policy.json"], ["app\\.gatecrasher\\policy.json"]])(
    "previews %s as the policy table",
    (pathRel) => {
      expect(filePreviewKind(pathRel)).toBe("gatecrasher");
    },
  );

  it.each([
    ["policy.json"],
    ["app/policy.json"],
    [".gatecrasher/model.json"],
    [".gatecrasher/surface.json"],
    ["x.gatecrasher/policy.json"],
    [".gatecrasher/old/policy.json"],
    [".gatecrasher/policy.json.bak"],
    [".GATECRASHER/policy.json"],
  ])("keeps %s plain JSON or nothing", (pathRel) => {
    expect(filePreviewKind(pathRel)).not.toBe("gatecrasher");
  });

  // The open file is asked about by its path now, not its name: for every other kind the folder
  // must change nothing.
  const DIRS = ["", "src/", "/abs/", "~/", "dir.v2/", "a.md/", ".gatecrasher/", "x\\y/", "日本語/"];
  const NAMES = ["notes.md", "a.HTM", "c.svg", "d.tsv", "f.json", "policy.json", "Makefile", ".gitignore", "y.", "a.b.c.md", "z.png"];
  it.each(DIRS.flatMap((dir) => NAMES.map((name) => [dir, name])))("gives %s%s the kind its name alone gives", (dir, name) => {
    const pathRel = `${dir}${name}`;
    if (filePreviewKind(pathRel) === "gatecrasher") return;
    expect(filePreviewKind(pathRel)).toBe(filePreviewKind(name));
  });
});

// #2269, #2674. What the pane draws from the raw route instead of reading as text.
describe("fileMediaKind", () => {
  it.each([
    ["chart.png", "image"],
    ["photo.JPG", "image"],
    ["a.jpeg", "image"],
    ["anim.gif", "image"],
    ["x.webp", "image"],
    ["paper.pdf", "pdf"],
    ["PAPER.PDF", "pdf"],
    ["clip.mp4", "video"],
    ["clip.webm", "video"],
    ["clip.mov", "video"],
    ["song.mp3", "audio"],
    ["memo.m4a", "audio"],
    ["tone.wav", "audio"],
    ["tone.ogg", "audio"],
  ])("draws %s as %s", (name, kind) => {
    expect(fileMediaKind(name)).toBe(kind);
  });

  // An SVG is text, edited as such and previewed; the rest are read as text first.
  it.each([["chart.svg"], ["index.html"], ["notes.md"], ["archive.zip"], ["book.xlsx"], ["pdf"], ["clip.mp4.bak"], [""]])("does not draw %j", (name) => {
    expect(fileMediaKind(name)).toBeNull();
  });
});

// #2559. The documents the server renders take the app's colours; a page or an SVG is the file's own.
describe("previewFollowsAppTheme", () => {
  it.each([["markdown"], ["table"], ["json"], ["gatecrasher"]] as const)("draws a %s Preview in the app's colours", (kind) => {
    expect(previewFollowsAppTheme(kind)).toBe(true);
  });

  it.each([["html"], ["svg"], [null]] as const)("leaves %j on white", (kind) => {
    expect(previewFollowsAppTheme(kind)).toBe(false);
  });
});
