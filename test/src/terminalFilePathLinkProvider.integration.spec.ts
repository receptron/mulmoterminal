// Integration check against the REAL xterm Terminal (not the unit mock): confirms that
// our cell reading + column mapping + link ranges agree with how xterm actually stores
// wide (CJK) glyphs and numbers its columns. This is the part the pure unit tests can't
// vouch for.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { Terminal } from "@xterm/xterm";
import { createFilePathLinkProvider } from "../../src/composables/terminalFilePathLinkProvider";
import type { ILink } from "@xterm/xterm";
import type { FileLocation } from "../../src/composables/filePathLocation";

// xterm's Terminal.open() reaches for browser APIs jsdom omits; stub the few it needs.
beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

async function writeLine(term: Terminal, text: string): Promise<void> {
  await new Promise<void>((resolve) => term.write(text, resolve));
}

function provideLinks(
  term: Terminal,
  cwd: string | null,
  open: (url: string) => void,
  openInFiles: (filePath: string, cwd: string) => void = () => {},
  // Nothing enlarged is the default for these cases, so the pane declines and the routing
  // below it is what gets exercised.
  openInPane: (filePath: string, cwd: string, location: FileLocation | undefined, newTab: boolean) => boolean = () => false,
  openOutside: (absPath: string) => void = () => {},
): ILink[] | undefined {
  const provider = createFilePathLinkProvider(term, () => cwd, { openUrl: open, openInFiles, openInPane, openOutside });
  let result: ILink[] | undefined;
  provider.provideLinks(1, (links) => {
    result = links;
  });
  return result;
}

describe("createFilePathLinkProvider against real xterm", () => {
  it("linkifies the path after CJK text and opens the cwd-scoped raw URL", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "添付（dir/a.gif）");

    const open = vi.fn();
    const links = provideLinks(term, "/Users/me/proj", open);
    if (!links) throw new Error("expected the provider to return links");
    expect(links).toHaveLength(1);

    const [link] = links;
    expect(link.text).toBe("dir/a.gif");
    // 添(1-2) 付(3-4) （(5-6) d(7)…f(15) — real xterm columns, 1-based inclusive.
    expect(link.range).toEqual({ start: { x: 7, y: 1 }, end: { x: 15, y: 1 } });

    link.activate(new MouseEvent("click"), link.text);
    expect(open).toHaveBeenCalledWith("/api/files/raw?cwd=%2FUsers%2Fme%2Fproj&path=dir%2Fa.gif");

    term.dispose();
  });

  // The other arm of activate(): a source path never opens a tab, it hands the path to the
  // app's Files view (#808).
  it("hands a clicked source path to the Files view instead of opening a tab", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see src/main.ts for details");

    const open = vi.fn();
    const openInFiles = vi.fn();
    const links = provideLinks(term, "/Users/me/proj", open, openInFiles);
    if (!links) throw new Error("expected the provider to return links");

    const [link] = links;
    expect(link.text).toBe("src/main.ts");
    link.activate(new MouseEvent("click"), link.text);
    expect(openInFiles).toHaveBeenCalledWith("src/main.ts", "/Users/me/proj", undefined);
    expect(open).not.toHaveBeenCalled();

    term.dispose();
  });

  // The pane gets first refusal (#910). Taking the click has to stop BOTH of the routes
  // below it — a path that opened in the pane and also in a new tab would be the worst of
  // each, and the tab is what the pane exists to avoid.
  it("stops at the pane when it takes the click, opening neither a tab nor the Files view", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see src/main.ts and docs/a.md and dir/a.gif");

    const open = vi.fn();
    const openInFiles = vi.fn();
    const openInPane = vi.fn(() => true);
    const links = provideLinks(term, "/Users/me/proj", open, openInFiles, openInPane);
    if (!links) throw new Error("expected the provider to return links");
    expect(links.map((l) => l.text)).toEqual(["src/main.ts", "docs/a.md", "dir/a.gif"]);

    links.forEach((link) => link.activate(new MouseEvent("click"), link.text));
    expect(openInPane.mock.calls).toEqual([
      ["src/main.ts", "/Users/me/proj", undefined, false],
      ["docs/a.md", "/Users/me/proj", undefined, false],
      ["dir/a.gif", "/Users/me/proj", undefined, false],
    ]);
    expect(open).not.toHaveBeenCalled();
    expect(openInFiles).not.toHaveBeenCalled();

    term.dispose();
  });

  // #3005. Cmd (macOS) or Ctrl (elsewhere) on the click asks the pane for a new tab, as the tree does;
  // a plain click and one with only Shift or Alt do not.
  it("asks the pane for a new tab only on Cmd or Ctrl", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see src/main.ts");

    const openInPane = vi.fn<(filePath: string, cwd: string, location: FileLocation | undefined, newTab: boolean) => boolean>(() => true);
    const [link] = provideLinks(term, "/Users/me/proj", vi.fn(), vi.fn(), openInPane) ?? [];
    if (!link) throw new Error("expected a link");
    const clicks: MouseEventInit[] = [{ metaKey: true }, { ctrlKey: true }, {}, { shiftKey: true }, { altKey: true }];
    clicks.forEach((init) => link.activate(new MouseEvent("click", init), link.text));
    expect(openInPane.mock.calls.map((call) => call[3])).toEqual([true, true, false, false, false]);

    term.dispose();
  });

  // #2573. The line printed after the path reaches whichever view takes the click.
  it("hands the pane and the Files view the line printed after the path", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "src/main.ts:42:7 and lib/b.ts(12,5)");

    const openInFiles = vi.fn();
    const openInPane = vi.fn((path: string) => path === "src/main.ts");
    const links = provideLinks(term, "/Users/me/proj", vi.fn(), openInFiles, openInPane);
    if (!links) throw new Error("expected the provider to return links");
    // The text is the path alone; the underline runs on over the location.
    expect(links.map((l) => [l.text, l.range.start.x, l.range.end.x])).toEqual([
      ["src/main.ts", 1, 16],
      ["lib/b.ts", 22, 35],
    ]);

    links.forEach((link) => link.activate(new MouseEvent("click"), link.text));
    expect(openInPane).toHaveBeenCalledWith("src/main.ts", "/Users/me/proj", { line: 42, col: 7 }, false);
    expect(openInFiles).toHaveBeenCalledWith("lib/b.ts", "/Users/me/proj", { line: 12, col: 5 });

    term.dispose();
  });

  // A right-click asks what the pointer is over (#3238): xterm tells each link when the pointer
  // enters and leaves it, and the provider passes that on as the path, the cwd and the line.
  it("reports the link under the pointer, and nothing once it leaves", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see src/a.ts:42 here");
    const hovered: unknown[] = [];
    const provider = createFilePathLinkProvider(term, () => "/proj", {
      openUrl: () => {},
      openInFiles: () => {},
      openInPane: () => false,
      openOutside: () => {},
      onHover: (link) => hovered.push(link),
    });
    let links: ILink[] | undefined;
    provider.provideLinks(1, (found) => {
      links = found;
    });
    const link = links?.[0];
    expect(link).toBeDefined();
    link?.hover?.(new MouseEvent("mousemove"), link.text);
    link?.leave?.(new MouseEvent("mousemove"), link.text);
    expect(hovered).toHaveLength(2);
    expect(hovered[0]).toEqual({ text: "src/a.ts", cwd: "/proj", location: { line: 42, col: null } });
    expect(hovered[1]).toBeNull();
  });

  // The hover is cleared by the hovered link's own leave or release, and by the cwd going unknown
  // (no links, so nothing is under the pointer) — never by another link's release: xterm releases a
  // line's cached links when the line changes, which may be a link the pointer left long ago.
  it("clears the hover only for the hovered link, and whenever the cwd becomes unknown", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see docs/a.md and src/a.ts");
    const hovered: unknown[] = [];
    let cwd: string | null = "/proj";
    const provider = createFilePathLinkProvider(term, () => cwd, {
      openUrl: () => {},
      openInFiles: () => {},
      openInPane: () => false,
      openOutside: () => {},
      onHover: (link) => hovered.push(link),
    });
    const provide = (): ILink[] | undefined => {
      let links: ILink[] | undefined;
      provider.provideLinks(1, (found) => {
        links = found;
      });
      return links;
    };
    const [doc, source] = provide() ?? [];
    if (!doc || !source) throw new Error("expected two links");
    doc.hover?.(new MouseEvent("mousemove"), doc.text);
    source.leave?.(new MouseEvent("mousemove"), source.text);
    source.dispose?.();
    expect(hovered).toEqual([{ text: "docs/a.md", cwd: "/proj", location: undefined }]);
    doc.dispose?.();
    expect(hovered).toEqual([{ text: "docs/a.md", cwd: "/proj", location: undefined }, null]);
    doc.hover?.(new MouseEvent("mousemove"), doc.text);
    cwd = null;
    expect(provide()).toBeUndefined();
    expect(hovered).toHaveLength(4);
    expect(hovered[3]).toBeNull();
    term.dispose();
  });

  // xterm hands activate() the mouseup of ANY button; a right-click is the menu's, and must not
  // also open the file the way a left click would (found by the real-app check on #3256).
  it("ignores an activation from a button other than the main one", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see docs/a.md and src/a.ts");
    const opened: string[] = [];
    const links = provideLinks(
      term,
      "/proj",
      (url) => opened.push(url),
      (filePath) => opened.push(`files:${filePath}`),
    );
    links?.forEach((link) => link.activate(new MouseEvent("mouseup", { button: 2 }), link.text));
    expect(opened).toEqual([]);
    links?.forEach((link) => link.activate(new MouseEvent("click", { button: 0 }), link.text));
    expect(opened).toHaveLength(2);
  });

  it("provides no links when the session cwd is unknown", async () => {
    const term = new Terminal({ cols: 80, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "dir/a.gif");
    expect(provideLinks(term, null, vi.fn())).toBeUndefined();
    term.dispose();
  });

  // #2260. The routes contain `path` within `cwd`, so a path outside the cell handed over with the
  // cell's cwd came back "path escapes the project root". It goes with its own directory instead.
  it.each([
    ["a document", "/tmp/report.md", "/api/files/browse/md?cwd=%2Ftmp&path=report.md"],
    ["a home-relative document", "~/Downloads/r.md", "/api/files/browse/md?cwd=~%2FDownloads&path=r.md"],
  ])("opens %s outside the cell against its own directory", async (_case, token, url) => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, `wrote ${token}`);
    const open = vi.fn();
    const [link] = provideLinks(term, "/Users/me/proj", open) ?? [];
    if (!link) throw new Error("expected a link");
    link.activate(new MouseEvent("click"), link.text);
    expect(open).toHaveBeenCalledWith(url);
    term.dispose();
  });

  it("hands source outside the cell to the Files view rooted at its directory", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "see ../other/notes.ts");
    const openInFiles = vi.fn();
    const [link] = provideLinks(term, "/Users/me/proj", vi.fn(), openInFiles) ?? [];
    if (!link) throw new Error("expected a link");
    link.activate(new MouseEvent("click"), link.text);
    expect(openInFiles).toHaveBeenCalledWith("notes.ts", "/Users/me/other", undefined);
    term.dispose();
  });

  // #3024. The raw route refuses a directory that is not served, so a file a tab SHOWS goes for a
  // one-file URL instead, with its whole path; one the Files view or a browse route handles does not.
  it.each([
    ["a video", "/tmp/out/clip.mp4", "/tmp/out/clip.mp4"],
    ["a home-relative image", "~/Pictures/a.png", "~/Pictures/a.png"],
    ["a PDF reached by climbing", "../shared/r.pdf", "/Users/me/shared/r.pdf"],
    ["an HTML page", "/tmp/site/index.html", "/tmp/site/index.html"],
    ["a file at the root", "/a.mp3", "/a.mp3"],
  ])("asks for a one-file URL for %s outside the cell", async (_case, token, absPath) => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, `wrote ${token}`);
    const open = vi.fn();
    const openOutside = vi.fn();
    const [link] =
      provideLinks(
        term,
        "/Users/me/proj",
        open,
        () => {},
        () => false,
        openOutside,
      ) ?? [];
    if (!link) throw new Error("expected a link");
    link.activate(new MouseEvent("click"), link.text);
    expect(openOutside).toHaveBeenCalledWith(absPath);
    expect(open).not.toHaveBeenCalled();
    term.dispose();
  });

  it.each([
    ["inside the cell", "out/clip.mp4"],
    ["a Markdown file outside", "/tmp/report.md"],
    ["source outside", "../other/notes.ts"],
  ])("does not ask for a one-file URL for %s", async (_case, token) => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, `wrote ${token}`);
    const openOutside = vi.fn();
    const [link] =
      provideLinks(
        term,
        "/Users/me/proj",
        vi.fn(),
        () => {},
        () => false,
        openOutside,
      ) ?? [];
    if (!link) throw new Error("expected a link");
    link.activate(new MouseEvent("click"), link.text);
    expect(openOutside).not.toHaveBeenCalled();
    term.dispose();
  });
});

// #3236. Which cell decides whether `\` separates: a Windows cwd does, anything else does not.
describe("Windows paths against real xterm", () => {
  const LINE = "edit C:\\w\\app\\src\\a.ts:12 and .claude\\e\\t.md";

  it("links them in a Windows cell over the printed columns, handing the `/` form to the pane", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, LINE);
    const openInPane = vi.fn(() => true);
    const links = provideLinks(term, "C:\\w\\app", vi.fn(), () => {}, openInPane) ?? [];
    expect(links.map((l) => [l.text, l.range.start.x, l.range.end.x])).toEqual([
      ["C:/w/app/src/a.ts", 6, 25],
      [".claude/e/t.md", 31, 44],
    ]);
    links.forEach((link) => link.activate(new MouseEvent("click"), link.text));
    expect(openInPane.mock.calls).toEqual([
      ["C:/w/app/src/a.ts", "C:\\w\\app", { line: 12, col: null }, false],
      [".claude/e/t.md", "C:\\w\\app", undefined, false],
    ]);
    term.dispose();
  });

  it("leaves them alone in a macOS or Linux cell", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, LINE);
    expect(provideLinks(term, "/Users/me/proj", vi.fn())).toBeUndefined();
    term.dispose();
  });
});

// #3246. A path holding a space, enclosed as an agent's tool line prints it, is one link over the
// columns it was printed in, and the click hands the pane the whole path.
describe("a path holding a space against real xterm", () => {
  it("links it whole and hands the whole path to the pane", async () => {
    const term = new Terminal({ cols: 120, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, "Read(/Users/me/proj/My Docs/a.md)");
    const openInPane = vi.fn(() => true);
    const links = provideLinks(term, "/Users/me/proj", vi.fn(), () => {}, openInPane) ?? [];
    expect(links.map((l) => [l.text, l.range.start.x, l.range.end.x])).toEqual([["/Users/me/proj/My Docs/a.md", 6, 32]]);
    links.forEach((link) => link.activate(new MouseEvent("click"), link.text));
    expect(openInPane.mock.calls).toEqual([["/Users/me/proj/My Docs/a.md", "/Users/me/proj", undefined, false]]);
    term.dispose();
  });
});

// A path broken onto the next row links whole (#3920), with a range that starts on one buffer line
// and ends on the next — what xterm needs to underline and hit-test both halves.
describe("a path that runs onto the next row, in real xterm", () => {
  const COLS = 40;

  function linksOn(term: Terminal, bufferLineNumber: number): ILink[] {
    const provider = createFilePathLinkProvider(term, () => "/Users/me/proj", {
      openUrl: () => {},
      openInFiles: () => {},
      openInPane: () => false,
      openOutside: () => {},
    });
    let result: ILink[] = [];
    provider.provideLinks(bufferLineNumber, (links) => {
      result = links ?? [];
    });
    return result;
  }

  it("joins an agent's break: the row filled to the edge, the next indented", async () => {
    const term = new Terminal({ cols: COLS, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    const first = "- 動画：output/mock/a-long-name-that-ro"; // 2 + 6 + 31 columns: one short of the edge
    await writeLine(term, `\r\n${first}\r\n  w.mp4（約81秒）`);

    const expected = { start: { x: 9, y: 2 }, end: { x: 7, y: 3 } };
    [2, 3].forEach((line) => {
      const links = linksOn(term, line);
      expect(links.map((link) => link.text)).toEqual(["output/mock/a-long-name-that-row.mp4"]);
      expect(links[0]?.range).toEqual(expected);
    });
    term.dispose();
  });

  it("joins xterm's own soft wrap, which it marks on the continuation row", async () => {
    const term = new Terminal({ cols: COLS, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    const path = `docs/${"x".repeat(COLS)}.md`;
    await writeLine(term, `see ${path} end`);

    expect(term.buffer.active.getLine(1)?.isWrapped).toBe(true);
    expect(linksOn(term, 2).map((link) => link.text)).toEqual([path]);
    expect(linksOn(term, 1)[0]?.range).toEqual({ start: { x: 5, y: 1 }, end: { x: "see ".length + path.length - COLS, y: 2 } });
    term.dispose();
  });

  it("leaves a whole path that ends a row and the words below it apart", async () => {
    const term = new Terminal({ cols: COLS, rows: 10, allowProposedApi: true });
    term.open(document.createElement("div"));
    await writeLine(term, `${" ".repeat(COLS - 1 - "src/foo.ts".length)}src/foo.ts\r\n  and the tests`);

    expect(linksOn(term, 1).map((link) => link.text)).toEqual(["src/foo.ts"]);
    expect(linksOn(term, 2)).toEqual([]);
    term.dispose();
  });
});
