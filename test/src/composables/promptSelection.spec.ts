import { describe, it, expect } from "vitest";
import { appOwnsMouse, isInPrompt, isLineByLineSelection, promptRows, selectedCells } from "../../../src/composables/promptSelection";

const COLS = 20;
const ROWS = 8;
const BORDER = "─".repeat(COLS);
const SCREEN = ["Claude Code", "", "⏺ hello", BORDER, "❯ first row", "  second row", BORDER, "  auto mode on"];

const withRow = (row: number, text: string): string[] => SCREEN.map((line, at) => (at === row ? text : line));

describe("appOwnsMouse", () => {
  it.each([
    ["what tmux asks for every pane", [1000, 1002, 1006], false],
    ["any-motion asked by the app", [1000, 1002, 1003, 1006], true],
    ["any-motion without SGR", [1003], false],
    ["nothing", [], false],
  ])("%s", (_name, modes, expected) => {
    expect(appOwnsMouse(new Set(modes))).toBe(expected);
  });
});

describe("promptRows", () => {
  it("is the rows between the borders, from any row of the box", () => {
    expect(promptRows(SCREEN, 4)).toEqual({ top: 4, bottom: 5 });
    expect(promptRows(SCREEN, 5)).toEqual({ top: 4, bottom: 5 });
  });

  it("accepts a top border that carries the session's name", () => {
    expect(promptRows(withRow(3, "────── my-session ─"), 4)).toEqual({ top: 4, bottom: 5 });
  });

  it("does not take a rule the user typed for a border", () => {
    expect(promptRows(withRow(5, "  ──────"), 4)).toEqual({ top: 4, bottom: 5 });
  });

  it.each([
    ["no top border", withRow(3, ""), 4],
    ["no bottom border", withRow(6, ""), 4],
    ["the cursor on a border", SCREEN, 3],
    ["the cursor above the box", SCREEN, 1],
    ["the cursor below the box", SCREEN, 7],
    ["an empty screen", [], 0],
  ])("is null with %s", (_name, lines, cursorRow) => {
    expect(promptRows(lines, cursorRow)).toBeNull();
  });
});

describe("selectedCells", () => {
  it("turns an exclusive 0-based end into an inclusive 1-based one", () => {
    expect(selectedCells({ start: { x: 2, y: 4 }, end: { x: 7, y: 4 } }, 0, COLS, ROWS)).toEqual({ first: { col: 3, row: 5 }, last: { col: 7, row: 5 } });
  });

  it("measures rows from the top of the viewport", () => {
    expect(selectedCells({ start: { x: 0, y: 104 }, end: { x: 1, y: 105 } }, 100, COLS, ROWS)).toEqual({ first: { col: 1, row: 5 }, last: { col: 1, row: 6 } });
  });

  it("reads an end at column 0 as the end of the row above", () => {
    expect(selectedCells({ start: { x: 2, y: 4 }, end: { x: 0, y: 5 } }, 0, COLS, ROWS)?.last).toEqual({ col: COLS, row: 5 });
  });

  it("reads a start after the last column as the start of the row below", () => {
    expect(selectedCells({ start: { x: COLS, y: 4 }, end: { x: 7, y: 5 } }, 0, COLS, ROWS)).toEqual({ first: { col: 1, row: 6 }, last: { col: 7, row: 6 } });
  });

  it.each([
    ["empty after the last column", { start: { x: COLS, y: 4 }, end: { x: COLS, y: 4 } }, 0],
    ["empty", { start: { x: 3, y: 4 }, end: { x: 3, y: 4 } }, 0],
    ["empty at column 0", { start: { x: 0, y: 4 }, end: { x: 0, y: 4 } }, 0],
    ["above the viewport", { start: { x: 0, y: 4 }, end: { x: 3, y: 6 } }, 5],
    ["below the viewport", { start: { x: 0, y: 7 }, end: { x: 3, y: 8 } }, 0],
  ])("is null when %s", (_name, range, viewportTop) => {
    expect(selectedCells(range, viewportTop, COLS, ROWS)).toBeNull();
  });
});

describe("isInPrompt", () => {
  const cells = (firstRow: number, lastRow: number) => ({ first: { col: 3, row: firstRow }, last: { col: 5, row: lastRow } });

  it.each([
    ["inside", 5, 6, true],
    ["in the conversation", 3, 3, false],
    ["from the conversation into the box", 3, 5, false],
    ["on the top border", 4, 5, false],
    ["from the box past its bottom border", 6, 8, false],
  ])("%s", (_name, first, last, expected) => {
    expect(isInPrompt(cells(first, last), SCREEN, 4)).toBe(expected);
  });
});

const EXHAUSTIVE_WIDTH = 4;

interface ColumnCase {
  pair: [string, string];
  from: number;
  to: number;
}

function everyColumnCase(): ColumnCase[] {
  const alphabet = ["a", "b", " "];
  const rows = Array.from({ length: EXHAUSTIVE_WIDTH }).reduce<string[]>((made) => made.flatMap((row) => alphabet.map((char) => row + char)), [""]);
  const columns = Array.from({ length: EXHAUSTIVE_WIDTH + 1 }, (_, x) => x);
  const pairs = rows.flatMap((top) => rows.map((bottom): [string, string] => [top, bottom]));
  const ranges = columns.flatMap((from) => columns.map((to) => ({ from, to })));
  return pairs.flatMap((pair) => ranges.map((range) => ({ pair, ...range })));
}

/** Which columns of the span hold something other than a blank. */
const inked = (row: string, from: number, to: number): string => [...row].map((char, x) => (x >= from && x < to && char !== " " ? x : "")).join();

describe("isLineByLineSelection", () => {
  const rows = ["❯\u00a0abcde", "  XYZ12rest", "  tail"];
  const reader =
    (wrappedRow?: number) =>
    (y: number): { isWrapped: boolean; text: (from: number, to?: number) => string } | undefined => {
      const row = rows[y];
      return row === undefined ? undefined : { isWrapped: y === wrappedRow, text: (from, to) => row.slice(from, to).trimEnd() };
    };
  const range = { start: { x: 4, y: 0 }, end: { x: 7, y: 1 } };

  it.each([
    ["one row", { start: { x: 2, y: 0 }, end: { x: 4, y: 0 } }, "ab", undefined],
    ["two rows", range, "cde\n  XYZ12", undefined],
    ["two rows, as Windows joins them", range, "cde\r\n  XYZ12", undefined],
    ["a row that wraps onto the next", range, "cde  XYZ12", 1],
    ["three rows", { start: { x: 0, y: 0 }, end: { x: 4, y: 2 } }, "❯ abcde\n  XYZ12rest\n  ta", undefined],
  ])("holds for %s", (_name, selected, text, wrappedRow) => {
    expect(isLineByLineSelection(selected, text, reader(wrappedRow))).toBe(true);
  });

  it.each([
    ["short of the first row's end", range, "c\nZ12"],
    ["reaching it, without the next row's start", range, "cde\nZ12"],
    ["dragged back to the first column", { start: { x: 4, y: 0 }, end: { x: 0, y: 1 } }, "❯ ab\n  XY"],
  ])("fails for a column %s", (_name, selected, text) => {
    expect(isLineByLineSelection(selected, text, reader())).toBe(false);
  });

  it("refuses text that reads the same as a column, where a line repeats itself", () => {
    const repeated = ["❯ xabcabc", "  a  atail"];
    const rowAt = (y: number) => {
      const row = repeated[y];
      return row === undefined ? undefined : { isWrapped: false, text: (from: number, to?: number) => row.slice(from, to).trimEnd() };
    };
    expect(isLineByLineSelection({ start: { x: 6, y: 0 }, end: { x: 3, y: 1 } }, "abc\n  a", rowAt)).toBe(false);
  });

  // Every range over every pair of short rows from an alphabet small enough to repeat itself: a
  // column selection is accepted only when it highlights exactly the characters the cells would.
  // Every range over every pair of short rows from an alphabet small enough to repeat itself: a
  // column selection is accepted only when it highlights exactly the characters the cells would.
  it("never accepts a column that highlights other characters than the cells hold", () => {
    const accepted = everyColumnCase().filter(({ pair, from, to }) => {
      const rowAt = (y: number) => ({ isWrapped: false, text: (start: number, end?: number) => (pair[y] ?? "").slice(start, end).trimEnd() });
      const selected = pair.map((row) => row.slice(Math.min(from, to), Math.max(from, to)).trimEnd()).join("\n");
      return isLineByLineSelection({ start: { x: from, y: 0 }, end: { x: to, y: 1 } }, selected, rowAt);
    });
    const wrong = accepted.filter(({ pair: [top, bottom], from, to }) => {
      const [left, right] = [Math.min(from, to), Math.max(from, to)];
      return inked(top, left, right) !== inked(top, from, top.length) || inked(bottom, left, right) !== inked(bottom, 0, to);
    });
    expect(accepted.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});
