import { describe, it, expect } from "vitest";
import {
  computeRowLinks,
  continuationColumn,
  MAX_JOINED_ROWS,
  RIGHT_EDGE_SLACK_COLUMNS,
  type RowLink,
  type TerminalCell,
  type TerminalRow,
} from "../../src/composables/terminalWrappedRows";
import type { FilePathLinkOptions } from "../../src/composables/terminalFilePathLinks";

const COLUMNS = 40;
const WIDE = /[\u3000-\u9fff\uff00-\uffef]/;

// A row as xterm stores it: `text` from column 0, padded with unwritten cells to the width; a wide
// glyph takes a width-2 cell and a width-0 one.
function row(text: string, isWrapped = false, columns = COLUMNS): TerminalRow {
  const cells: TerminalCell[] = [...text].flatMap((ch) =>
    WIDE.test(ch)
      ? [
          { chars: ch, width: 2 },
          { chars: "", width: 0 },
        ]
      : [{ chars: ch, width: 1 }],
  );
  while (cells.length < columns) cells.push({ chars: "", width: 1 });
  return { cells, isWrapped };
}

const columnsOf = (text: string): number => [...text].reduce((sum, ch) => sum + (WIDE.test(ch) ? 2 : 1), 0);

// A row whose text ends `left` columns short of the right edge, with `lead` at its start.
const endingShortBy = (text: string, left: number, lead = ""): TerminalRow => row(lead + " ".repeat(COLUMNS - left - columnsOf(lead) - columnsOf(text)) + text);

const texts = (rows: TerminalRow[], at: number): string[] => computeRowLinks(rows, at).map((link) => link.text);

describe("a path Claude Code broke at its box edge", () => {
  // The issue's shape: a list item, the path cut mid-word, the next row indented.
  const rows = [endingShortBy("output/mock/a-long-name-ro", 1, "- 動画："), row("  w.mp4（約81秒）")];

  it("links whole from either row, spanning both", () => {
    const [onFirst] = computeRowLinks(rows, 0);
    expect(onFirst?.text).toBe("output/mock/a-long-name-row.mp4");
    expect(onFirst?.start).toEqual({ row: 0, x: COLUMNS - 1 - "output/mock/a-long-name-ro".length + 1 });
    expect(onFirst?.end).toEqual({ row: 1, x: 3 + "w.mp4".length - 1 });
    expect(computeRowLinks(rows, 1)).toEqual([onFirst]);
  });

  it("joins as long as the row ends within the slack of the edge, and not past it", () => {
    const at = (left: number) => texts([endingShortBy("src/a/very-long-name", left), row("  x.ts")], 0);
    expect(at(0)).toEqual(["src/a/very-long-namex.ts"]);
    expect(at(RIGHT_EDGE_SLACK_COLUMNS)).toEqual(["src/a/very-long-namex.ts"]);
    expect(at(RIGHT_EDGE_SLACK_COLUMNS + 1)).toEqual([]);
  });

  it("joins a break before a slash", () => {
    expect(texts([endingShortBy("/private/tmp/claude-501/project", 1), row("  /9c83/scratch/a.md")], 1)).toEqual([
      "/private/tmp/claude-501/project/9c83/scratch/a.md",
    ]);
  });

  it("joins a path over three rows", () => {
    const rows3 = [endingShortBy("src/" + "a".repeat(20), 0), row("  " + "b".repeat(COLUMNS - 3)), row("  c/d.vue")];
    const expected = "src/" + "a".repeat(20) + "b".repeat(COLUMNS - 3) + "c/d.vue";
    [0, 1, 2].forEach((at) => expect(texts(rows3, at)).toEqual([expected]));
  });

  it("keeps a path that wraps soft (xterm's own wrap) whole, wherever it breaks", () => {
    const full = "x".repeat(COLUMNS - "see docs/".length);
    expect(texts([row("see docs/" + full), row("tail.md here", true)], 1)).toEqual([`docs/${full}tail.md`]);
    // No separator before the break: only the wrap mark says the rows are one line.
    const name = "y".repeat(COLUMNS - "see ".length);
    expect(texts([row("see " + name), row("z/a.md", true)], 1)).toEqual([`${name}z/a.md`]);
  });

  it("keeps the blanks at the end of a soft-wrapped row: they were printed", () => {
    expect(texts([row("see docs/a"), row("b.md", true)], 1)).toEqual([]);
  });
});

describe("rows that are separate lines", () => {
  it("does not join a whole path at the row end to the words below (the issue's example)", () => {
    const rows = [endingShortBy("- 変更したのは src/foo.ts", 1), row("  and the tests")];
    expect(texts(rows, 0)).toEqual(["src/foo.ts"]);
    expect(texts(rows, 1)).toEqual([]);
  });

  it("does not join two whole paths into one", () => {
    expect(texts([endingShortBy("src/foo.ts", 0), row("  docs/note.md")], 0)).toEqual(["src/foo.ts"]);
  });

  it("does not join a row that ends well short of the edge", () => {
    expect(texts([row("- output/mock/a-long-name-ro"), row("  w.mp4")], 0)).toEqual([]);
  });

  it("does not join a plain word to a path below it", () => {
    expect(texts([endingShortBy("read the", 0), row("  docs/a.md")], 1)).toEqual(["docs/a.md"]);
    // A lone word filling the row's text is not the middle of a path unless the row continues one.
    expect(texts([endingShortBy("foo", 0), row("  bar/baz.md")], 1)).toEqual(["bar/baz.md"]);
  });

  it("does not join when no link would cross the seam, and reads each row as before", () => {
    const rows = [endingShortBy("see src/lib and src/a.ts dir/x", 0), row("  plain words")];
    expect(texts(rows, 0)).toEqual(["src/a.ts"]);
  });

  it("reads a row alone again when the seam joined nothing, so its own path still links", () => {
    // `//host/dir` + `a/b.md` reads as a URL, which is no path: row 1 is a line of its own.
    expect(texts([endingShortBy("see //host/dir", 0), row("  a/b.md")], 1)).toEqual(["a/b.md"]);
    // A link that ends on the row above does not cross the seam.
    expect(texts([endingShortBy("a/x.ts //host/dir", 0), row("  a/b.md")], 1)).toEqual(["a/b.md"]);
  });

  it("does not join to a blank row", () => {
    expect(continuationColumn(endingShortBy("src/a/b", 0), row(""))).toBeNull();
  });
});

describe("a break after a hyphen", () => {
  it("joins when the next piece would not have fitted in what was left", () => {
    expect(texts([endingShortBy("example/a-long-file-", 4), row("  name-that.mp4")], 0)).toEqual(["example/a-long-file-name-that.mp4"]);
  });

  it("does not join when the next piece would have fitted, exactly or with room", () => {
    // `name-` takes five columns.
    expect(texts([endingShortBy("example/a-long-file-", 5), row("  name-that.mp4")], 0)).toEqual([]);
    expect(texts([endingShortBy("example/a-long-file-", 6), row("  name-that.mp4")], 0)).toEqual([]);
  });
});

describe("the reach of a chain", () => {
  it("stops after MAX_JOINED_ROWS rows each way", () => {
    const middle = Array.from({ length: MAX_JOINED_ROWS + 2 }, () => row("  " + "m".repeat(COLUMNS - 3)));
    const rows = [endingShortBy("src/" + "a".repeat(10), 0), ...middle, row("  end.ts")];
    expect(texts(rows, rows.length - 1)).toEqual([]);
    expect(texts(rows, 0)).toEqual([]);
  });

  it("gives only the links on the row asked about", () => {
    const rows = [endingShortBy("a/x.ts src/long-pa", 0), row("  th/b.ts")];
    expect(texts(rows, 0)).toEqual(["a/x.ts", "src/long-path/b.ts"]);
    expect(texts(rows, 1)).toEqual(["src/long-path/b.ts"]);
  });

  it("reads one row alone exactly as before", () => {
    expect(texts([row("あ dir/x.png and src/a.ts:12")], 0)).toEqual(["dir/x.png", "src/a.ts"]);
  });
});

describe("a Windows cell", () => {
  it("joins a backslash path broken at the edge", () => {
    const rows = [endingShortBy("C:\\work\\a-long-fol", 0), row("  der\\b.ts")];
    expect(computeRowLinks(rows, 0, { windowsPaths: true }).map((link) => link.text)).toEqual(["C:/work/a-long-folder/b.ts"]);
  });
});

// A crossing link's columns on row `at`; a link alone on the row there was half of it.
const underCrossing = (crossing: RowLink[], at: number, link: RowLink): boolean =>
  crossing.some((cross) => (cross.start.row < at || cross.start.x <= link.end.x) && (cross.end.row > at || cross.end.x >= link.start.x));

function expectUncrossedLinksAsAlone(rows: TerminalRow[], at: number, options: FilePathLinkOptions): void {
  const alone = computeRowLinks([rows[at] ?? row("")], 0, options).map((link) => ({
    ...link,
    start: { ...link.start, row: at },
    end: { ...link.end, row: at },
  }));
  const joined = computeRowLinks(rows, at, options);
  const crossing = joined.filter((link) => link.start.row !== link.end.row);
  expect(joined.filter((link) => link.start.row === link.end.row)).toEqual(alone.filter((link) => !underCrossing(crossing, at, link)));
}

// Joining rows adds links that cross them; it must never change one that does not. Paragraphs of
// paths and words, broken the way Claude Code breaks them or soft-wrapped, from a fixed seed.
describe("generated paragraphs", () => {
  const WORDS = [
    "see",
    "and",
    "src/a.ts",
    "docs/a-long-name-of-a-file.md",
    "/private/tmp/x-1/y/z.json",
    "~/c/d.vue",
    "x:12",
    "（約81秒）",
    "動画：",
    "C:\\w\\long-dir\\f.ts",
    "a-b-c-d",
    "dir/",
  ];
  const PARAGRAPHS = 400;

  function generator(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  function paragraph(random: () => number): TerminalRow[] {
    const columns = 12 + Math.floor(random() * 30);
    const joiner = random() < 0.5 ? " " : "";
    const text = Array.from({ length: 4 + Math.floor(random() * 8) }, () => WORDS[Math.floor(random() * WORDS.length)]).join(joiner);
    const soft = random() < 0.4;
    const glyphs = [...text];
    const rows: TerminalRow[] = [];
    while (glyphs.length > 0) {
      const indent = soft || rows.length === 0 ? "" : "  ";
      const room = columns - indent.length - (soft ? 0 : Math.floor(random() * 3));
      const taken: string[] = [];
      while (glyphs.length > 0 && columnsOf(taken.join("") + (glyphs[0] ?? "")) <= room) taken.push(glyphs.shift() ?? "");
      if (taken.length === 0) taken.push(glyphs.shift() ?? "");
      rows.push(row(indent + taken.join(""), soft && rows.length > 0, columns));
    }
    return rows;
  }

  it("finds every link that stays on one row exactly as reading that row alone does", () => {
    const random = generator(3920);
    Array.from({ length: PARAGRAPHS }, () => paragraph(random)).forEach((rows) => {
      const windowsPaths = random() < 0.3;
      rows.forEach((_one, at) => expectUncrossedLinksAsAlone(rows, at, { windowsPaths }));
    });
  });
});
