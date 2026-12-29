// @vitest-environment node
import { describe, it, expect } from "vitest";
import { LATE_HOOK_WINDOW_MS, forgetJustEnded, hasJustEnded, noteJustEnded } from "../../../server/session/just-ended";

describe("just ended", () => {
  it("holds for the window, and no longer", () => {
    noteJustEnded("a", 1000);
    expect(hasJustEnded("a", 1000)).toBe(true);
    expect(hasJustEnded("a", 1000 + LATE_HOOK_WINDOW_MS - 1)).toBe(true);
    expect(hasJustEnded("a", 1000 + LATE_HOOK_WINDOW_MS)).toBe(false);
  });

  it("starts again with a second end, and is one session's only", () => {
    noteJustEnded("b", 1000);
    noteJustEnded("b", 2000);
    noteJustEnded("c", 1000 + LATE_HOOK_WINDOW_MS);
    expect(hasJustEnded("b", 1000 + LATE_HOOK_WINDOW_MS)).toBe(true);
    expect(hasJustEnded("never", 1000)).toBe(false);
  });

  it("is over once the session runs again", () => {
    noteJustEnded("d", 1000);
    forgetJustEnded("d");
    expect(hasJustEnded("d", 1000)).toBe(false);
  });
});
