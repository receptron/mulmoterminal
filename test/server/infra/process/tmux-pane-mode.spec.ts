// @vitest-environment node
// What tmux's answer to PANE_MODE_FORMAT means (#2207, #3649). Outside copy-mode `scroll_position` is
// empty; inside it counts lines up from the bottom and equals `history_size` at the top (tmux 3.6a).
import { describe, it, expect } from "vitest";
import { PANE_MODE_FORMAT, parsePaneModeState, samePaneModeState } from "../../../../server/infra/process/tmux-pane-mode";

describe("parsePaneModeState", () => {
  it("asks for the four fields it reads, in order", () => {
    expect(PANE_MODE_FORMAT).toBe("#{pane_in_mode}|#{pane_mode}|#{scroll_position}|#{history_size}");
  });

  it("reads a pane outside any mode", () => {
    expect(parsePaneModeState("0|||365\n")).toEqual({ inCopyMode: false, atTop: false });
  });

  it("reads copy-mode below the top", () => {
    expect(parsePaneModeState("1|copy-mode|4|365\n")).toEqual({ inCopyMode: true, atTop: false });
    expect(parsePaneModeState("1|copy-mode|364|365")).toEqual({ inCopyMode: true, atTop: false });
  });

  it("reads copy-mode at the top", () => {
    expect(parsePaneModeState("1|copy-mode|365|365\n")).toEqual({ inCopyMode: true, atTop: true });
  });

  // Nothing above the screen: entering copy-mode is already the top.
  it("reads copy-mode over an empty history as the top", () => {
    expect(parsePaneModeState("1|copy-mode|0|0")).toEqual({ inCopyMode: true, atTop: true });
  });

  // `pane_in_mode` counts modes and other modes set it too, with no scroll position (Codex, round 1).
  // The banner has always followed the count; the top is a copy-mode fact.
  it("keeps the banner for a mode that is not copy-mode, with no top", () => {
    // What tmux 3.6a prints for view-mode (a `run-shell` result): a position of 0, not empty.
    expect(parsePaneModeState("1|view-mode|0|181")).toEqual({ inCopyMode: true, atTop: false });
    expect(parsePaneModeState("1|view-mode|0|0")).toEqual({ inCopyMode: true, atTop: false });
    expect(parsePaneModeState("1|choose-tree||365")).toEqual({ inCopyMode: true, atTop: false });
    expect(parsePaneModeState("2|copy-mode|365|365")).toEqual({ inCopyMode: true, atTop: true });
  });

  // A tmux (or psmux) that does not know a field must not cost the banner it already drove.
  it("keeps the banner when the fields after the mode count are unreadable", () => {
    ["1", "1|", "1|copy-mode", "1|copy-mode||365", "1|copy-mode|x|365", "1|copy-mode|1|", "1|#{pane_mode}|#{scroll_position}|#{history_size}"].forEach(
      (stdout) => expect([stdout, parsePaneModeState(stdout)]).toEqual([stdout, { inCopyMode: true, atTop: false }]),
    );
    expect(parsePaneModeState("0")).toEqual({ inCopyMode: false, atTop: false });
  });

  // An unreadable mode count must not read as "left copy-mode", which would take the banner down.
  it("returns null when the mode count itself is unreadable", () => {
    ["", "\n", "x|copy-mode|1|1", "-1|copy-mode|1|1", "true|copy-mode|1|1", "|copy-mode|1|1"].forEach((stdout) =>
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
