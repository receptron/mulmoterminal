// @vitest-environment node
// Whether a Ctrl-C now could be the second press that exits Claude Code. The host's clear before a
// chat send is a Ctrl-C, and Stop in the chat has just sent one.
import { describe, it, expect } from "vitest";
import { CLAUDE_EXIT_WINDOW_MS, EXIT_WINDOW_MARGIN_MS, carriesCtrlC, insideCtrlCExitWindow } from "../../../server/session/ctrl-c-exit-window.js";

const EDGE_MS = CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS;

describe("insideCtrlCExitWindow", () => {
  it.each([0, 1, 400, CLAUDE_EXIT_WINDOW_MS, CLAUDE_EXIT_WINDOW_MS + 1, EDGE_MS])("is inside %i ms after a Ctrl-C", (ms) => {
    expect(insideCtrlCExitWindow(ms)).toBe(true);
  });

  it.each([EDGE_MS + 1, 60_000, Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY])("is outside %d ms after one, or with none seen", (ms) => {
    expect(insideCtrlCExitWindow(ms)).toBe(false);
  });

  it("covers Claude's own window with room to spare, since both presses are timed when Claude reads them", () => {
    expect(EDGE_MS).toBeGreaterThan(CLAUDE_EXIT_WINDOW_MS);
    expect(EXIT_WINDOW_MARGIN_MS).toBeGreaterThan(0);
  });

  it("reads a clock that ran backwards, or a time that is not a number, as inside: nothing vouches for the clear", () => {
    expect(insideCtrlCExitWindow(-5)).toBe(true);
    expect(insideCtrlCExitWindow(Number.NEGATIVE_INFINITY)).toBe(true);
    expect(insideCtrlCExitWindow(Number.NaN)).toBe(true);
  });
});

describe("carriesCtrlC", () => {
  it.each(["\x03", "\x03\x1b[200~hi \x1b[201~", "abc\x03", "\x1b\x03"])("finds the Ctrl-C in %j", (chunk) => {
    expect(carriesCtrlC(chunk)).toBe(true);
  });

  it.each(["", "a", "\x1b", "\r", "\x04", "^C", "\x1b[200~hi \x1b[201~", "\x13"])("finds none in %j", (chunk) => {
    expect(carriesCtrlC(chunk)).toBe(false);
  });
});
