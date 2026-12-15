import { describe, it, expect } from "vitest";
import { wrappedUrlLinks } from "../../src/composables/terminalUrlRows";
import type { TerminalCell, TerminalRow } from "../../src/composables/terminalWrappedRows";
import { seededRandom } from "../helpers/seededRandom";

const COLUMNS = 60;
const WIDE = /[\u3000-\u9fff]/;

// A row as xterm stores it: a wide glyph is a width-2 cell then a width-0 one, padded to the width.
function row(text: string, isWrapped = false, columns = COLUMNS): TerminalRow {
  const cells: TerminalCell[] = [...text].flatMap((ch) =>
    WIDE.test(ch)
      ? [
          { chars: ch, width: 2 },
          { chars: "", width: 0 },
        ]
      : [{ chars: ch, width: 1 }],
  );
  if (cells.length > columns) throw new Error(`fixture row is wider than ${columns}: ${text}`);
  while (cells.length < columns) cells.push({ chars: "", width: 1 });
  return { cells, isWrapped };
}

// `text` placed so it ends `left` columns short of the right edge.
const endingShortBy = (text: string, left: number): string => " ".repeat(COLUMNS - left - text.length) + text;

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

  // The box ends up to the slack short of the edge, so a two-cell glyph with one box column left goes
  // to the next row: the break is forced though three terminal columns are unused.
  it("joins when the next glyph is too wide for the column left", () => {
    const start = "https://example.com/" + "a".repeat(35);
    const wide = rowsOf(["  " + start, "  文end"]);
    expect([texts(wide, 0), texts(wide, 1)]).toEqual([[start + "文end"], [start + "文end"]]);
    const narrow = rowsOf(["  " + start, "  bend"]);
    expect([texts(narrow, 0), texts(narrow, 1)]).toEqual([[], []]);
    const fartherFromEdge = rowsOf(["  " + start.slice(0, -1), "  文end"]);
    expect([texts(fartherFromEdge, 0), texts(fartherFromEdge, 1)]).toEqual([[], []]);
  });

  // The two runs must be WIDER than the indented row less the slack; exactly that wide fits the box.
  it("joins only past the width the box could hold", () => {
    const fits = rowsOf(["    https://example.com/" + "a".repeat(34), "  ab more"]);
    expect(texts(fits, 0)).toEqual([]);
    const url = "https://example.com/" + "a".repeat(35) + "ab";
    const overflows = rowsOf(["   https://example.com/" + "a".repeat(35), "  ab more"]);
    expect(texts(overflows, 0)).toEqual([url]);
  });

  it("links a URL over exactly eight rows from every one of them", () => {
    const url = "https://example.com/" + "a".repeat(58 * 8 - 20 - 10);
    const lines = Array.from({ length: 8 }, (_unused, index) => "  " + url.slice(index * 58, index * 58 + 58));
    lines[7] = `${lines[7]} ok`;
    const rows = rowsOf(lines);
    expect(rows.map((_unused, at) => texts(rows, at))).toEqual(rows.map(() => [url]));
  });

  // The width check counts columns, not UTF-16 units: here only the columns clear it.
  it("joins when the columns are wide enough though the characters are not", () => {
    const tail = "https://example.com/文文文文" + "a".repeat(30);
    expect(tail).toHaveLength(54);
    const rows = rowsOf(["  " + tail, "  ab more"]);
    expect(texts(rows, 0)).toEqual([tail + "ab"]);
    const head = "文文";
    const shorterTail = "https://example.com/" + "a".repeat(33);
    const atThreshold = rowsOf(["  see " + shorterTail, `  ${head} more`]);
    expect(texts(atThreshold, 1)).toEqual([shorterTail + head]);
  });

  // The width check counts columns, not characters: four wide glyphs are eight columns.
  it("joins a URL whose path holds wide glyphs", () => {
    const wide = "https://example.com/reports/2026/december/文文文文/weekly-summary-with-a-long-slug.html";
    const rows = rowsOf(["  " + wide.slice(0, 52), "  " + wide.slice(52)]);
    expect([texts(rows, 0), texts(rows, 1)]).toEqual([[wide], [wide]]);
  });

  it("joins an upper-case scheme, and leaves a closing bracket out", () => {
    const upper = "HTTPS" + URL.slice("https".length);
    const rows = rowsOf(["  [" + upper.slice(0, 57), "  " + upper.slice(57) + "] next"]);
    expect(texts(rows, 0)).toEqual([upper]);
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
    const rows = [row(URL.slice(0, COLUMNS)), row(URL.slice(COLUMNS), true)];
    expect(texts(rows, 0)).toEqual([]);
  });

  // A word-wrapper only splits a word wider than its box: a short URL that ends at the edge by chance,
  // followed by a word on the next row, is a URL and a word.
  it("a short URL that ends at the edge, with a word below it", () => {
    const rows = rowsOf([endingShortBy("a link https://ex.com/page", 0), "  and then carries on"]);
    expect(texts(rows, 0)).toEqual([]);
  });

  it("a URL whose row ends short of the edge", () => {
    expect(texts(rowsOf(["  https://example.com/reports/2026/december/weekly-summ", "  ary-with-a-long-slug.html"]), 0)).toEqual([]);
  });

  // Two links to two places: the second URL is not the first one's continuation, however wide the
  // first is and however the second is wrapped.
  it("a URL at the edge with another URL below it", () => {
    const edge = "  https://example.com/reports/2026/december/weekly-summary-w";
    [
      "  https://ex.org/abc",
      "  [https://ex.org/abc]",
      "  HTTPS://EX.ORG/ABC",
      "  Https://ex.org/abc",
      "  [hTTp://ex.org/abc]",
      "  <https://ex.org/abc>",
    ].forEach((below) => {
      const rows = rowsOf([edge, below]);
      expect([texts(rows, 0), texts(rows, 1)], below).toEqual([[], []]);
    });
  });

  // An agent indents what follows its break; an unindented row is the next thing printed.
  it("a row that is not indented below it, even past a soft wrap", () => {
    const edge = "  https://example.com/reports/2026/december/weekly-summary-w";
    expect(texts(rowsOf([edge, "Next thing"]), 0)).toEqual([]);
    const wrapped = [row(edge), row("i".repeat(COLUMNS), true), row("Next thing")];
    expect([0, 1, 2].map((at) => texts(wrapped, at))).toEqual([[], [], []]);
  });

  it("a URL the addon would refuse, such as one with a port that is not a number", () => {
    expect(texts(rowsOf([endingShortBy("https://example.com:bad/reports/2026/december/weekly-w", 0), "  ith-a-long-slug.html"]), 0)).toEqual([]);
  });

  // Read at most eight rows each way from the hovered one, a longer URL would come out as a different
  // prefix from each row; it is left alone from every row instead.
  it("a URL longer than the rows read around one", () => {
    const rows = rowsOf(["  https://example.com/" + "a".repeat(38), ...Array.from({ length: 9 }, () => "  " + "b".repeat(58)), "  end"]);
    expect(rows.map((_unused, at) => texts(rows, at))).toEqual(rows.map(() => []));
  });

  // The chain is measured before the trailing characters a URL cannot end on are trimmed, so a last
  // row of them does not bring the link back inside the limit from some rows only.
  it("a chain over the limit whose last full row is characters a URL cannot end on", () => {
    const narrow = 14;
    const lines = ["  https://a.co", ...Array.from({ length: 7 }, () => "  " + "a".repeat(12)), "  " + "~".repeat(12), "  end"];
    const rows = lines.map((line) => row(line, false, narrow));
    expect(rows.map((_unused, at) => texts(rows, at))).toEqual(rows.map(() => []));
  });

  // Neither row holds a scheme until they are joined, so only the joined text can show two URLs.
  it("a second URL whose own scheme is split across rows, soft-wrapped or broken by the agent", () => {
    const narrow = 10;
    const soft = [row("https://a/", false, narrow), row("  [https:/", false, narrow), row("/b.co/x]", true, narrow)];
    const agent = [row("https://a/", false, narrow), row("  [https:/", false, narrow), row("  /b.co/x]", false, narrow)];
    [soft, agent].forEach((rows) => expect(rows.map((_unused, at) => texts(rows, at))).toEqual(rows.map(() => [])));
  });

  it("links a plain http URL too", () => {
    const rows = rowsOf(["  http://example.com/reports/2026/december/weekly-summary-wi", "  th-a-long-slug.html"]);
    expect(texts(rows, 1)).toEqual(["http://example.com/reports/2026/december/weekly-summary-with-a-long-slug.html"]);
  });

  it("a row whose next row starts with no URL character", () => {
    expect(texts(rowsOf(["  https://example.com/reports/2026/december/weekly-summary-w", "  (see above)"]), 0)).toEqual([]);
  });

  it("an edge-ending run that holds no URL", () => {
    expect(texts(rowsOf(["  example.com/reports/2026/december/weekly-summary-with-a-lo", "  ng-slug.html"]), 0)).toEqual([]);
  });
});

const SCHEMES = ["https://", "http://", "HTTPS://", "Https://", "hTTp://"];
type Random = ReturnType<typeof seededRandom>;

// Two URLs back to back, in rows of a random width, all soft-wrapped or all broken by an agent.
function backToBack(random: Random, segments: string[]): { urls: string[]; rows: TerminalRow[] } {
  const width = 12 + random.below(40);
  const indent = random.below(3);
  const urlOf = (n: number): string => `${random.pick(SCHEMES)}h${n}.co/${Array.from({ length: 1 + random.below(6) }, () => random.pick(segments)).join("/")}`;
  const urls = [urlOf(0), urlOf(1)];
  const soft = random.below(2) === 0;
  const rows: TerminalRow[] = [];
  for (let rest = `${urls[0]}${random.pick([" ", "", " [", "["])}${urls[1]}${random.pick(["", "]", " ok"])}`; rest.length > 0;) {
    const lead = rows.length === 0 || soft ? "" : " ".repeat(indent);
    const take = width - lead.length - random.below(2);
    rows.push(row(lead + rest.slice(0, take), soft && rows.length > 0, width));
    rest = rest.slice(take);
  }
  return { urls, rows };
}

const namesOneOf = (urls: string[], link: string): boolean =>
  urls.some((url) => url.startsWith(link) || link.startsWith(url)) && !/https?:\/\//i.test(link.slice(1));

const linksFromEveryRow = ({ urls, rows }: { urls: string[]; rows: TerminalRow[] }) =>
  rows.flatMap((_unused, at) => texts(rows, at).map((link) => ({ urls, rows, link })));

const shown = (rows: TerminalRow[]): string => rows.map((r) => r.cells.map((cell) => cell.chars || " ").join("")).join("|");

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
      const box = width - random.below(3);
      const lead = "is ";
      const pieces = [url.slice(0, box - lead.length)];
      for (let rest = url.slice(box - lead.length); rest.length > 0; rest = rest.slice(box - indent)) pieces.push(rest.slice(0, box - indent));
      const rows = pieces.map((piece, index) => row((index === 0 ? lead : " ".repeat(indent)) + piece, false, width));
      if (pieces.length < 2) return;
      broken += 1;
      rows.forEach((_unused, at) => expect(texts(rows, at), `width ${width}, row ${at}: ${url}`).toEqual([url]));
    });
    expect(broken).toBeGreaterThan(100);
  });

  // Two URLs printed one after the other, broken anywhere: no link may run from one into the other.
  it("never joins two URLs into one destination", () => {
    const random = seededRandom(40621);
    const links = Array.from({ length: 400 }, () => backToBack(random, SEGMENTS)).flatMap(linksFromEveryRow);
    expect(links.length).toBeGreaterThan(0);
    links.forEach(({ urls, rows, link }) => expect(namesOneOf(urls, link), `${shown(rows)} -> ${link}`).toBe(true));
  });
});
