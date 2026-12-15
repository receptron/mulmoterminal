// The wrapped-URL provider against the REAL xterm Terminal: rows as xterm stores an agent's break
// (no `isWrapped`), and as it stores its own soft wrap, which stays WebLinksAddon's.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { Terminal, type ILink } from "@xterm/xterm";
import { createWrappedUrlLinkProvider } from "../../src/composables/terminalUrlLinkProvider";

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
});
