// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { keysAreWithin } from "../../../src/composables/chatPeekWindow";

function cellWithBox(): { cell: HTMLElement; box: HTMLTextAreaElement } {
  const cell = document.createElement("div");
  const box = document.createElement("textarea");
  cell.append(box);
  document.body.append(cell);
  return { cell, box };
}

afterEach(() => document.body.replaceChildren());

describe("keysAreWithin", () => {
  it("is true while the focus is inside the cell", () => {
    const { cell, box } = cellWithBox();
    box.focus();
    expect(keysAreWithin(cell)).toBe(true);
  });

  it("is true while nothing in particular is focused", () => {
    const { cell } = cellWithBox();
    expect(keysAreWithin(cell)).toBe(true);
  });

  // A dialog in a tiled cell must not take the keys from the chat the user is typing into.
  it("is false while another cell holds the focus", () => {
    const mine = cellWithBox();
    const other = cellWithBox();
    other.box.focus();
    expect(keysAreWithin(mine.cell)).toBe(false);
    expect(keysAreWithin(null)).toBe(false);
  });

  // The message box takes the keys back from the terminal only: a button of the same cell that
  // opened a panel over the chat keeps them.
  it("tells the cell's terminal from the rest of the cell", () => {
    const { cell, box } = cellWithBox();
    const terminal = document.createElement("div");
    const keys = document.createElement("textarea");
    terminal.append(keys);
    cell.append(terminal);
    box.focus();
    expect(keysAreWithin(terminal)).toBe(false);
    keys.focus();
    expect(keysAreWithin(terminal)).toBe(true);
  });
});
