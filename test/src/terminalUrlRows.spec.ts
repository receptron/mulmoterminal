import { describe, it, expect } from "vitest";
import { wrappedUrlLinks } from "../../src/composables/terminalUrlRows";
import { TERMINAL_URL } from "../../common/terminalUrl";
import type { TerminalCell, TerminalRow } from "../../src/composables/terminalWrappedRows";
import { seededRandom } from "../helpers/seededRandom";

const COLUMNS = 60;

function row(text: string, isWrapped = false, columns = COLUMNS): TerminalRow {
  const cells: TerminalCell[] = [...text].map((ch) => ({ chars: ch, width: 1 }));
  while (cells.length < columns) cells.push({ chars: "", width: 1 });
  return { cells, isWrapped };
}

const rowsOf = (lines: string[]): TerminalRow[] => lines.map((line) => row(line));
const texts = (rows: TerminalRow[], at: number): string[] => wrappedUrlLinks(rows, at).map((link) => link.text);

const URL = "https://example.com/reports/2026/december/weekly-summary-with-a-long-slug.html";

describe("a URL an agent broke at its box edge", () => {
  // Captured from Codex at 60 columns (#4062): `capture-pane -J` does not join them, so the break is
  // the agent's own, and the next row is indented.
  const captured = rowsOf([
    "• The render landed at",
    "  /Users/someone/projects/very-long-project-name/output/rend",
    "  ers/final-cut-2026-12-15/scene-03-closeup.mp4 and the page",
    "  is",
    "  https://example.com/reports/2026/december/weekly-summary-w",
    "  ith-a-long-slug.html for review.",
  ]);

  it("links the whole URL from either row", () => {
    expect(texts(captured, 4)).toEqual([URL]);
    expect(texts(captured, 5)).toEqual([URL]);
  });

  it("puts the link on the cells the two halves occupy", () => {
    const [link] = wrappedUrlLinks(captured, 5);
    expect(link?.start).toEqual({ row: 4, x: 3 });
    expect(link?.end).toEqual({ row: 5, x: 22 });
  });

  it("links nothing on the rows around it", () => {
    expect(texts(captured, 1)).toEqual([]);
    expect(texts(captured, 3)).toEqual([]);
  });

  it("leaves sentence punctuation and a closing bracket out, as a one-row URL does", () => {
    for (const end of [".", ",", ")", "!", "?", ":"]) {
      const rows = rowsOf(["  https://example.com/reports/2026/december/weekly-summary-w", `  ith-a-long-slug.html${end} next`]);
      expect(texts(rows, 0)).toEqual([URL]);
    }
  });

  it("joins a URL whose scheme the edge cut", () => {
    for (const cut of ["htt", "https:", "https:/", "https://"]) {
      const rest = URL.slice(cut.length);
      const rows = rowsOf([" ".repeat(COLUMNS - cut.length - 6) + "see " + cut, "  " + rest.slice(0, 58), "  " + rest.slice(58) + " ok"]);
      expect(texts(rows, 1), cut).toEqual([URL]);
    }
  });

  it("follows a URL over three rows, from the middle one too", () => {
    const long = "https://example.com/a/very/long/path/that/keeps/going/and/going/past/two/rows/of/the/box/and/then/some/more/to/reach/a/third/end.html";
    expect(long.length).toBeGreaterThan(56 + 58);
    const rows = rowsOf(["see " + long.slice(0, 56), "  " + long.slice(56, 114), "  " + long.slice(114) + " ok"]);
    expect([0, 1, 2].map((at) => texts(rows, at))).toEqual([[long], [long], [long]]);
  });
});

describe("what stays the one-row link provider's", () => {
  it("a URL that fits on its row", () => {
    expect(texts(rowsOf(["  see https://example.com/a.html for it", "  and more"]), 0)).toEqual([]);
  });

  it("a URL xterm itself wrapped", () => {
    const rows = [row("https://example.com/reports/2026/december/weekly-summary-with"), row("-a-long-slug.html", true)];
    expect(texts(rows, 0)).toEqual([]);
  });

  // A word-wrapper only splits a word wider than its box: a short URL that ends at the edge by chance,
  // followed by a word on the next row, is a URL and a word.
  it("a short URL that ends at the edge, with a word below it", () => {
    const rows = rowsOf([`  the long sentence that ends with a link https://ex.com/page`, "  and then carries on"]);
    expect(texts(rows, 0)).toEqual([]);
  });

  it("a URL whose row ends short of the edge", () => {
    expect(texts(rowsOf(["  https://example.com/reports/2026/december/weekly-summ", "  ary-with-a-long-slug.html"]), 0)).toEqual([]);
  });

  it("a row whose next row starts with no URL character", () => {
    expect(texts(rowsOf(["  https://example.com/reports/2026/december/weekly-summary-w", "  (see above)"]), 0)).toEqual([]);
  });

  it("an edge-ending run that holds no URL", () => {
    expect(texts(rowsOf(["  example.com/reports/2026/december/weekly-summary-with-a-lo", "  ng-slug.html"]), 0)).toEqual([]);
  });
});

describe("any long URL, broken at any box width", () => {
  const SEGMENTS = ["reports", "2026", "a-b-c", "x_y", "q=1&r=2", "%E3%81%82", "page.html", "v1.2", "~me", "@scope", "#frag"];

  it("links whole, and as the one-row pattern reads it", () => {
    const random = seededRandom(4062);
    let broken = 0;
    Array.from({ length: 300 }).forEach(() => {
      const width = 40 + random.below(60);
      const indent = 1 + random.below(3);
      const segments = Array.from({ length: 8 + random.below(12) }, () => random.pick(SEGMENTS));
      const url = `https://example.com/${segments.join("/")}`;
      const expected = TERMINAL_URL.exec(url)?.[0];
      const box = width - random.below(3);
      const lead = "is ";
      const pieces = [url.slice(0, box - lead.length)];
      for (let rest = url.slice(box - lead.length); rest.length > 0; rest = rest.slice(box - indent)) pieces.push(rest.slice(0, box - indent));
      const rows = pieces.map((piece, index) => row((index === 0 ? lead : " ".repeat(indent)) + piece, false, width));
      if (pieces.length < 2) return;
      broken += 1;
      rows.forEach((_unused, at) => expect(texts(rows, at), `width ${width}, row ${at}: ${url}`).toEqual([expected]));
    });
    expect(broken).toBeGreaterThan(100);
  });
});
