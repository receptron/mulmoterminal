// @vitest-environment node
// The `paneMode` frame as the browser reads it (#2207, #3649).
import { describe, it, expect } from "vitest";
import { paneModeOf } from "../../common/paneModeFrame";

describe("paneModeOf", () => {
  it("reads both answers off a paneMode frame", () => {
    expect(paneModeOf({ type: "paneMode", inCopyMode: true, atTop: true })).toEqual({ inCopyMode: true, atTop: true });
    expect(paneModeOf({ type: "paneMode", inCopyMode: true, atTop: false })).toEqual({ inCopyMode: true, atTop: false });
    expect(paneModeOf({ type: "paneMode", inCopyMode: false, atTop: false })).toEqual({ inCopyMode: false, atTop: false });
  });

  // A server from before #3649 sends no `atTop`; it has never reported a top, so there is none.
  it("reads a missing or malformed atTop as not at the top", () => {
    [undefined, null, 1, "true", {}].forEach((atTop) =>
      expect(paneModeOf({ type: "paneMode", inCopyMode: true, atTop })).toEqual({ inCopyMode: true, atTop: false }),
    );
    expect(paneModeOf({ type: "paneMode", inCopyMode: true })).toEqual({ inCopyMode: true, atTop: false });
  });

  // The top of copy-mode's history is a copy-mode fact; outside it there is nothing to be at the top of.
  it("never reports the top outside copy-mode", () => {
    expect(paneModeOf({ type: "paneMode", inCopyMode: false, atTop: true })).toEqual({ inCopyMode: false, atTop: false });
  });

  // Null leaves the banner as it was; false would take it down while keys are still being eaten.
  it("returns null for a malformed paneMode frame", () => {
    [undefined, null, 1, 0, "true", "false", {}].forEach((inCopyMode) => expect(paneModeOf({ type: "paneMode", inCopyMode })).toBeNull());
    expect(paneModeOf({ type: "paneMode" })).toBeNull();
  });

  it("returns null for any other frame, even one carrying the fields", () => {
    expect(paneModeOf({ type: "output", inCopyMode: true, atTop: true })).toBeNull();
    expect(paneModeOf({ inCopyMode: true })).toBeNull();
  });
});
