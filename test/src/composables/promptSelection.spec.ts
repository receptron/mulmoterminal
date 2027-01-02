import { describe, it, expect } from "vitest";
import { appOwnsMouse, isInPrompt, isLinearSelection, promptRows, selectedCells } from "../../../src/composables/promptSelection";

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

  it.each([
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

describe("isLinearSelection", () => {
  const twoRows = { first: { col: 3, row: 5 }, last: { col: 5, row: 6 } };

  it("holds for any selection on one row", () => {
    expect(isLinearSelection({ first: { col: 3, row: 5 }, last: { col: 5, row: 5 } }, "fir", "first row")).toBe(true);
  });

  it("holds when the first row is selected to its end, whatever kind of space it holds", () => {
    expect(isLinearSelection(twoRows, "first row\n  sec", "first\u00a0row  ")).toBe(true);
  });

  it("fails for a column selection", () => {
    expect(isLinearSelection(twoRows, "fir\nsec", "first row")).toBe(false);
  });
});
