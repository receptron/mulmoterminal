// The wrapped-URL provider against the REAL xterm Terminal: rows as xterm stores an agent's break
// (no `isWrapped`), and as it stores its own soft wrap, which stays WebLinksAddon's.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { Terminal, type ILink } from "@xterm/xterm";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { createWrappedUrlLinkProvider, openUrlInNewTab, registerUrlLinks } from "../../src/composables/terminalUrlLinkProvider";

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

const URL = "https://example.com/reports/2026/december/weekly-summary-with-a-long-slug.html";
const MAIN_BUTTON = 0;
const MIDDLE_BUTTON = 1;
const SECONDARY_BUTTON = 2;

async function terminalWith(text: string): Promise<Terminal> {
  const term = new Terminal({ cols: 60, rows: 10, allowProposedApi: true });
  term.open(document.createElement("div"));
  await new Promise<void>((resolve) => term.write(text, resolve));
  return term;
}

function linksOn(term: Terminal, line: number, open: (url: string) => void = () => {}): ILink[] | undefined {
  let result: ILink[] | undefined;
  createWrappedUrlLinkProvider(term, open).provideLinks(line, (links) => {
    result = links;
  });
  return result;
}

describe("createWrappedUrlLinkProvider against real xterm", () => {
  const AGENT_BROKEN = ["  is", "  https://example.com/reports/2026/december/weekly-summary-w", "  ith-a-long-slug.html for review."].join("\r\n");

  it("links the whole URL across the agent's break, from either row", async () => {
    const term = await terminalWith(AGENT_BROKEN);
    [2, 3].forEach((line) => {
      const [link] = linksOn(term, line) ?? [];
      expect(link?.text).toBe(URL);
      expect(link?.range).toEqual({ start: { x: 3, y: 2 }, end: { x: 22, y: 3 } });
    });
    expect(linksOn(term, 1)).toBeUndefined();
  });

  it("opens it on a left click only", async () => {
    const term = await terminalWith(AGENT_BROKEN);
    const open = vi.fn();
    const [link] = linksOn(term, 2, open) ?? [];
    link?.activate(new MouseEvent("mouseup", { button: SECONDARY_BUTTON }), URL);
    link?.activate(new MouseEvent("mouseup", { button: MIDDLE_BUTTON }), URL);
    expect(open).not.toHaveBeenCalled();
    link?.activate(new MouseEvent("mouseup", { button: MAIN_BUTTON }), URL);
    expect(open).toHaveBeenCalledWith(URL);
  });

  it("leaves a URL xterm soft-wrapped, and one on a single row, to the addon", async () => {
    const term = await terminalWith(`${URL} and https://example.com/a.html`);
    expect(term.buffer.active.getLine(1)?.isWrapped).toBe(true);
    expect(linksOn(term, 1)).toBeUndefined();
    expect(linksOn(term, 2)).toBeUndefined();
  });

  it("counts a wide glyph as the two columns xterm gives it", async () => {
    const wide = "https://example.com/reports/2026/december/文文文文/weekly-summary-with-a-long-slug.html";
    const term = await terminalWith(["  " + wide.slice(0, 52), "  " + wide.slice(52)].join("\r\n"));
    expect([1, 2].map((line) => linksOn(term, line)?.map((link) => link.text))).toEqual([[wide], [wide]]);
  });

  // xterm wraps a wide glyph that does not fit in the last column whole, leaving that column blank.
  // Read as a space it would cut the URL there; it is no part of what was printed.
  it("joins across the blank xterm leaves before a wrapped wide glyph, after an agent break", async () => {
    const edge = "https://example.com/reports/2026/december/weekly-summary-w";
    const url = `${edge}${"x".repeat(57)}文end`;
    const term = await terminalWith(`  ${edge}\r\n  ${"x".repeat(57)}文end`);
    expect(term.buffer.active.getLine(2)?.isWrapped).toBe(true);
    [1, 2, 3].forEach((line) => {
      const links = linksOn(term, line);
      expect(links?.map((link) => link.text)).toEqual([url]);
      expect(links?.[0]?.range).toEqual({ start: { x: 3, y: 1 }, end: { x: 5, y: 3 } });
    });
  });

  // A space printed in the last column is text: the URL ends before it.
  it("stops at a space printed in the last column before a wrapped wide glyph", async () => {
    const edge = "https://example.com/reports/2026/december/weekly-summary-w";
    const term = await terminalWith(`  ${edge}\r\n  ${"x".repeat(57)} 文end`);
    expect(term.buffer.active.getLine(2)?.isWrapped).toBe(true);
    [1, 2].forEach((line) => expect(linksOn(term, line)?.map((link) => link.text)).toEqual([`${edge}${"x".repeat(57)}`]));
    expect(linksOn(term, 3)).toBeUndefined();
  });

  it("joins across that blank before an agent break, too", async () => {
    const start = "https://example.com/" + "a".repeat(37);
    const url = `${start}文${"b".repeat(56)}tail`;
    const term = await terminalWith(`  ${start}文${"b".repeat(56)}\r\n  tail more`);
    expect(term.buffer.active.getLine(1)?.isWrapped).toBe(true);
    [1, 2, 3].forEach((line) => expect(linksOn(term, line)?.map((link) => link.text)).toEqual([url]));
  });

  // The cell holds " " when a space was printed and "" when nothing was: the first is a separator.
  it.each([
    ["  https://example.com \r\n  Next thing", "a space printed after it"],
    ["  https://example.com\u3000\r\n  Next thing", "an ideographic space printed after it"],
    ["  https://example.com\u00a0\r\n  Next thing", "a no-break space printed after it"],
    ["  https://example.com\r\n  @example.org", "a word that would make its host a user name"],
  ])("leaves a URL followed by %s alone on both rows", async (printed) => {
    const term = new Terminal({ cols: 23, rows: 6, allowProposedApi: true });
    await new Promise<void>((resolve) => term.write(printed, resolve));
    const below = term.buffer.active.getLine(1);
    expect(below?.isWrapped).toBe(false);
    expect(below?.translateToString(true).trimStart().slice(0, 1)).toMatch(/[N@]/);
    [1, 2].forEach((line) => expect(linksOn(term, line)).toBeUndefined());
  });

  it("does not absorb a second URL whose scheme xterm wrapped mid-way", async () => {
    const term = new Terminal({ cols: 10, rows: 6, allowProposedApi: true });
    await new Promise<void>((resolve) => term.write("https://a/\r\n  [https://b.co/x]", resolve));
    expect(term.buffer.active.getLine(2)?.isWrapped).toBe(true);
    const registered = vi.spyOn(term, "registerLinkProvider");
    registerUrlLinks(term, () => {});
    [1, 2, 3].forEach((line) => {
      let links: ILink[] | undefined;
      registered.mock.calls[0]?.[0].provideLinks(line, (found) => {
        links = found;
      });
      expect(links).toBeUndefined();
    });
  });

  // xterm's link ranges are absolute buffer lines: far from the top, the range must still land there.
  it("gives absolute ranges far down the buffer, from either half", async () => {
    const term = await terminalWith(`${"\r\n".repeat(10)}  https://example.com/reports/2026/december/weekly-summary-w\r\n  ith-a-long-slug.html`);
    [11, 12].forEach((line) => expect(linksOn(term, line)?.[0]?.range).toEqual({ start: { x: 3, y: 11 }, end: { x: 22, y: 12 } }));
  });

  it("opens through window.open by default", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const term = await terminalWith("  https://example.com/reports/2026/december/weekly-summary-w\r\n  ith-a-long-slug.html");
    const registered = vi.spyOn(term, "registerLinkProvider");
    registerUrlLinks(term);
    let links: ILink[] | undefined;
    registered.mock.calls[0]?.[0].provideLinks(1, (found) => {
      links = found;
    });
    links?.[0]?.activate(new MouseEvent("mouseup", { button: MAIN_BUTTON }), links[0].text);
    expect(opened).toHaveBeenCalledWith(URL, "_blank", "noopener,noreferrer");
    opened.mockRestore();
  });

  it("opens a URL in a new tab with no opener", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    openUrlInNewTab(URL);
    expect(open).toHaveBeenCalledWith(URL, "_blank", "noopener,noreferrer");
    open.mockRestore();
  });
});

// xterm keeps the first-registered link where two overlap, so the order IS the behaviour: the
// wrapped-URL provider must come before the addon's, or the addon's first half wins.
describe("registerUrlLinks", () => {
  it("registers the wrapped-URL provider before the addon's, and loads the addon", async () => {
    const term = await terminalWith("  is");
    const registered = vi.spyOn(term, "registerLinkProvider");
    const loaded = vi.spyOn(term, "loadAddon");
    const open = vi.fn();
    registerUrlLinks(term, open);

    expect(loaded).toHaveBeenCalledTimes(1);
    expect(loaded.mock.calls[0]?.[0]).toBeInstanceOf(WebLinksAddon);
    expect(registered).toHaveBeenCalledTimes(2);
    expect(registered.mock.invocationCallOrder[0]).toBeLessThan(loaded.mock.invocationCallOrder[0] ?? 0);
    await new Promise<void>((resolve) =>
      term.write(["", "  https://example.com/reports/2026/december/weekly-summary-w", "  ith-a-long-slug.html"].join("\r\n"), resolve),
    );
    let first: ILink[] | undefined;
    registered.mock.calls[0]?.[0].provideLinks(2, (links) => {
      first = links;
    });
    expect(first?.map((link) => link.text)).toEqual([URL]);
    first?.[0]?.activate(new MouseEvent("mouseup", { button: MAIN_BUTTON }), URL);
    expect(open).toHaveBeenCalledWith(URL);
  });

  it.each(["[https://ex.org/abc]", "Https://ex.org/abc"])("does not absorb %s below an edge-ending URL", async (below) => {
    const term = await terminalWith(`  https://example.com/reports/2026/december/weekly-summary-w\r\n  ${below}`);
    const registered = vi.spyOn(term, "registerLinkProvider");
    registerUrlLinks(term, () => {});
    [1, 2].forEach((line) => {
      let links: ILink[] | undefined;
      registered.mock.calls[0]?.[0].provideLinks(line, (found) => {
        links = found;
      });
      expect(links).toBeUndefined();
    });
  });
});
