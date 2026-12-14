import { describe, it, expect, beforeEach, vi } from "vitest";
import { setFilesPaneOpener, openInFilesPane, tryOpenInPane } from "../../../src/composables/filesPaneOpener";

// #910. The seam between a clicked terminal path and the grid's right pane.
// What matters is the FALLBACK: every "no" here has to leave the click for the route it had
// before, so the two decisions this module owns (can the pane render it, is it under this
// cell's directory) are asserted alongside the grid's own veto.
describe("tryOpenInPane", () => {
  const CWD = "/Users/me/proj";

  beforeEach(() => setFilesPaneOpener(null));

  it("hands a source path to the pane, relative to the cwd", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("/Users/me/proj/src/main.ts", CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenCalledWith(CWD, "src/main.ts", undefined, false, "s1", null);
  });

  // #2573. The line an agent named after the path rides along to the pane.
  it("hands the pane the location named after the path", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("src/main.ts", CWD, { line: 42, col: 7 }, false, "s1")).toBe(true);
    expect(opener).toHaveBeenCalledWith(CWD, "src/main.ts", { line: 42, col: 7 }, false, "s1", null);
  });

  // #3005. Cmd/Ctrl on the terminal click reaches the pane as "open in a new tab".
  it("hands the pane the new-tab request, with or without a location", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, true, "s1")).toBe(true);
    expect(tryOpenInPane("src/main.ts", CWD, { line: 42, col: null }, true, "s1")).toBe(true);
    expect(opener.mock.calls).toEqual([
      [CWD, "src/main.ts", undefined, true, "s1", null],
      [CWD, "src/main.ts", { line: 42, col: null }, true, "s1", null],
    ]);
  });

  // The pane is CodeMirror plus a Markdown preview, so the rendered routes belong to it too —
  // these are exactly the paths that used to cost a browser tab.
  it.each(["notes.md", "data.json", "rows.csv", "rows.tsv", "src/main.ts", "log.txt"])("takes %s", (name) => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane(name, CWD, undefined, false, "s1")).toBe(true);
  });

  // #2269: what an agent draws — a chart as a PNG, an SVG, an HTML report — stays in the grid.
  it.each(["shot.png", "chart.svg", "report.html", "page.htm"])("takes %s into the pane", (name) => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane(name, CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenCalledWith(CWD, name, undefined, false, "s1", null);
  });

  // #2674: a PDF, a video and a sound are drawn in the pane too, from the same raw route a tab used.
  it.each(["paper.pdf", "clip.mp4", "memo.m4a"])("takes %s into the pane", (name) => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane(name, CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenCalledWith(CWD, name, undefined, false, "s1", null);
  });

  it("leaves a PDF to its tab when no pane is open", () => {
    setFilesPaneOpener(null);
    expect(tryOpenInPane("paper.pdf", CWD, undefined, false, "s1")).toBe(false);
  });

  // But a tab is NOT a view for a type the browser cannot display — it is a download that starts
  // with no warning (#2038). `archive.zip` moved out of the list above for exactly that: the pane
  // shows no empty editor now, it says the file cannot be previewed and offers to open it in the
  // application that owns it.
  it.each(["archive.zip", "book.xlsx", "report.docx"])("takes %s, which a tab would only download", (name) => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane(name, CWD, undefined, false, "s1")).toBe(true);
  });

  // #3238. The cell the click came from rides along, so the tiled grid can open the pane beside IT;
  // a terminal with no session yet says so with null rather than being dropped.
  it("hands the pane the session the click came from, null included", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, null)).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, "src/main.ts", undefined, false, null, null);
  });

  // #3238, part 5. A text file outside the cell is handed over by its ABSOLUTE path — joined the way
  // the routes take it — and the pane shows it on its own, the tree staying on the cell's directory.
  it("hands a text file outside the cell's directory over by its absolute path", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("/etc/hosts.ts", CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, "/etc/hosts.ts", undefined, false, "s1", null);
    expect(tryOpenInPane("../other/report.md", CWD, { line: 3, col: null }, true, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, "/Users/me/other/report.md", { line: 3, col: null }, true, "s1", null);
    expect(tryOpenInPane("~/notes/a.md", CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, "~/notes/a.md", undefined, false, "s1", null);
  });

  it("joins a Windows cell's outside path with the separator the routes take", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("C:\\other\\a.ts", "C:\\work\\app", undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith("C:\\work\\app", "C:/other/a.ts", undefined, false, "s1", null);
  });

  // #4033: a page, a picture, a PDF or media outside the cell opens in the pane too, by its absolute
  // path; the pane draws it through the one-file URL a tab would have got.
  it.each([
    ["/tmp/shot.png", "/tmp/shot.png"],
    ["../out/report.html", "/Users/me/out/report.html"],
    ["~/Movies/clip.mp4", "~/Movies/clip.mp4"],
    ["/tmp/paper.pdf", "/tmp/paper.pdf"],
    ["/tmp/chart.svg", "/tmp/chart.svg"],
  ])("takes %s outside the cell into the pane", (name, handed) => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane(name, CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, handed, undefined, false, "s1", null);
  });

  // With no pane to take it, the click still reaches its tab.
  it("leaves an outside page to its tab when the grid declines", () => {
    setFilesPaneOpener(() => false);
    expect(tryOpenInPane("/tmp/report.html", CWD, undefined, false, "s1")).toBe(false);
  });

  // A tab would only download these; the pane names the file and offers to open it in the app that
  // owns it, outside the cell as inside.
  it("takes a file outside the cell that a tab would only download", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    expect(tryOpenInPane("/tmp/book.xlsx", CWD, undefined, false, "s1")).toBe(true);
    expect(opener).toHaveBeenLastCalledWith(CWD, "/tmp/book.xlsx", undefined, false, "s1", null);
  });

  // The grid declines when there is no room for the pane, or when the pane trails the zoom. Its "no"
  // has to reach the caller intact, or the click opens nowhere at all.
  it("passes the grid's own refusal through", () => {
    setFilesPaneOpener(() => false);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, "s1")).toBe(false);
  });

  it("declines when no pane is registered at all (the single view)", () => {
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, "s1")).toBe(false);
    expect(openInFilesPane(CWD, "src/main.ts", undefined, false, "s1")).toBe(false);
  });

  // TerminalGrid clears the opener on unmount. Leaving a stale one registered would report
  // success for a click that reaches a pane no longer on screen.
  it("stops taking clicks once the opener is cleared", () => {
    setFilesPaneOpener(() => true);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, "s1")).toBe(true);
    setFilesPaneOpener(null);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, "s1")).toBe(false);
  });
});

// #3506. A remote cell's path has no tab or Files view to fall back to, and the gateway serves only
// the cell's directory: any file under it goes to the pane with the host, and nothing outside it.
describe("tryOpenInPane for a remote cell", () => {
  const CWD = "/srv/proj";

  beforeEach(() => setFilesPaneOpener(null));

  it("hands any file under the cell's directory to the pane, with the host", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    ["src/main.ts", "/srv/proj/out/book.xlsx", "./a/../shot.png"].forEach((text) => expect(tryOpenInPane(text, CWD, undefined, false, "s1", "lx")).toBe(true));
    expect(opener.mock.calls).toEqual([
      [CWD, "src/main.ts", undefined, false, "s1", "lx"],
      [CWD, "out/book.xlsx", undefined, false, "s1", "lx"],
      [CWD, "shot.png", undefined, false, "s1", "lx"],
    ]);
  });

  it("hands nothing outside it", () => {
    const opener = vi.fn(() => true);
    setFilesPaneOpener(opener);
    ["/etc/hosts.md", "../up.ts", "~/notes/a.md", "/srv/projx/a.ts"].forEach((text) =>
      expect(tryOpenInPane(text, CWD, undefined, false, "s1", "lx")).toBe(false),
    );
    expect(opener).not.toHaveBeenCalled();
  });

  it("says so when the grid declines", () => {
    setFilesPaneOpener(() => false);
    expect(tryOpenInPane("src/main.ts", CWD, undefined, false, "s1", "lx")).toBe(false);
  });
});
