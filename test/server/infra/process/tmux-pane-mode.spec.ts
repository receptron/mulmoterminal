// @vitest-environment node
// What tmux's answer to PANE_MODE_FORMAT means (#2207, #3649). The shapes are the ones a tmux 3.6a
// pane printed: outside copy-mode `scroll_position` is empty, inside it counts lines up from the
// bottom and equals `history_size` at the top.
import { describe, it, expect } from "vitest";
import { PANE_MODE_FORMAT, parsePaneModeState, samePaneModeState } from "../../../../server/infra/process/tmux-pane-mode";

describe("parsePaneModeState", () => {
  it("asks for the three fields it reads, in order", () => {
    expect(PANE_MODE_FORMAT).toBe("#{pane_in_mode} #{scroll_position} #{history_size}");
  });

  it("reads a pane outside copy-mode", () => {
    expect(parsePaneModeState("0  365\n")).toEqual({ inCopyMode: false, atTop: false });
  });

  it("reads copy-mode below the top", () => {
    expect(parsePaneModeState("1 4 365\n")).toEqual({ inCopyMode: true, atTop: false });
    expect(parsePaneModeState("1 364 365")).toEqual({ inCopyMode: true, atTop: false });
  });

  it("reads copy-mode at the top", () => {
    expect(parsePaneModeState("1 365 365\n")).toEqual({ inCopyMode: true, atTop: true });
  });

  // Nothing above the screen: entering copy-mode is already the top.
  it("reads copy-mode over an empty history as the top", () => {
    expect(parsePaneModeState("1 0 0")).toEqual({ inCopyMode: true, atTop: true });
  });

  // An unreadable answer must not read as "left copy-mode", which would take the banner down.
  it("returns null for anything tmux would not print", () => {
    ["", "\n", "1", "0", "2 1 1", "1  365", "x 1 1", "1 -1 3", "1 1 1 1", "true 1 1"].forEach((stdout) =>
      expect([stdout, parsePaneModeState(stdout)]).toEqual([stdout, null]),
    );
  });
});

describe("samePaneModeState", () => {
  it("is the same only when both answers match", () => {
    const top = { inCopyMode: true, atTop: true };
    expect(samePaneModeState(top, { inCopyMode: true, atTop: true })).toBe(true);
    expect(samePaneModeState(top, { inCopyMode: true, atTop: false })).toBe(false);
    expect(samePaneModeState({ inCopyMode: false, atTop: false }, { inCopyMode: true, atTop: false })).toBe(false);
  });

  it("is never the same as nothing published yet", () => {
    expect(samePaneModeState(undefined, { inCopyMode: false, atTop: false })).toBe(false);
  });
});
