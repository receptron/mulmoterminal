import { describe, expect, it } from "vitest";
import { PEEK_ROWS, peekBand } from "../../../src/composables/dialogPeek";

const screen = (rows: number, used: number): string[] => Array.from({ length: rows }, (_unused, y) => (y < used ? `line ${y}` : ""));

describe("peekBand", () => {
  // A long session: the screen is full, so the dialog is at the bottom of it.
  it("takes the rows ending at the last line with anything on it", () => {
    expect(peekBand(screen(40, 40))).toEqual({ first: 40 - PEEK_ROWS, last: 39 });
  });

  // A session that has only just started draws from the top, and the dialog is up there with it.
  it("follows the content when it ends above the bottom of the screen", () => {
    expect(peekBand(screen(40, 22))).toEqual({ first: 22 - PEEK_ROWS, last: 21 });
  });

  it("starts at the top when there are fewer rows than the window shows", () => {
    expect(peekBand(screen(40, 5))).toEqual({ first: 0, last: 4 });
  });

  it("ignores rows of spaces below the content", () => {
    expect(peekBand(["one", "two", "   ", ""], 3)).toEqual({ first: 0, last: 1 });
  });

  it("shows the top rows of a blank screen rather than nothing", () => {
    expect(peekBand(screen(40, 0))).toEqual({ first: 0, last: PEEK_ROWS - 1 });
    expect(peekBand(["", ""], 5)).toEqual({ first: 0, last: 1 });
  });

  it("takes the size it is given", () => {
    expect(peekBand(screen(40, 30), 4)).toEqual({ first: 26, last: 29 });
  });
});
