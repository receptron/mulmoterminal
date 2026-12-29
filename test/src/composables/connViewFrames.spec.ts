// A view-only frame moves exactly the field it carries, and a finale is counted rather than
// flagged, so the view reacts to each one even when two arrive at the same level.
import { describe, it, expect } from "vitest";
import { applySessionExit, applySessionOutput, applyViewFrame, type ConnViewState } from "../../../src/composables/connViewFrames";

const view = (): ConnViewState => ({
  status: "connected",
  serverCwd: "/w",
  inCopyMode: false,
  copyModeAtTop: false,
  scrolledUpInApp: false,
  heatLevel: 0,
  heatFinales: 0,
  activeAgents: 0,
  isSilent: false,
  sessionEnded: false,
  commandExited: false,
});

describe("applyViewFrame", () => {
  it("sets the copy-mode flag from a paneMode frame and nothing else", () => {
    const v = view();
    applyViewFrame(v, { type: "paneMode", inCopyMode: true });
    expect(v).toEqual({ ...view(), inCopyMode: true });
  });

  it("sets the top of copy-mode from a paneMode frame (#3649), and clears it on leaving", () => {
    const v = view();
    applyViewFrame(v, { type: "paneMode", inCopyMode: true, atTop: true });
    expect(v).toEqual({ ...view(), inCopyMode: true, copyModeAtTop: true });
    applyViewFrame(v, { type: "paneMode", inCopyMode: false, atTop: false });
    expect(v).toEqual(view());
  });

  // The caller writes the wheel's scroll debt off on this: it was counted against tmux's history.
  it("answers true only for the frame that takes the pane out of copy-mode", () => {
    const v = view();
    expect(applyViewFrame(v, { type: "paneMode", inCopyMode: false, atTop: false })).toBe(false);
    expect(applyViewFrame(v, { type: "paneMode", inCopyMode: true, atTop: false })).toBe(false);
    expect(applyViewFrame(v, { type: "paneMode", inCopyMode: true, atTop: true })).toBe(false);
    expect(applyViewFrame(v, { type: "heat", level: 2, finale: false })).toBe(false);
    expect(applyViewFrame(v, { type: "paneMode", inCopyMode: false, atTop: false })).toBe(true);
    expect(applyViewFrame(v, { type: "paneMode", inCopyMode: false, atTop: false })).toBe(false);
    expect(applyViewFrame(undefined, { type: "paneMode", inCopyMode: false, atTop: false })).toBe(false);
  });

  it("sets the heat level from a heat frame and nothing else", () => {
    const v = view();
    applyViewFrame(v, { type: "heat", level: 3, finale: false });
    expect(v).toEqual({ ...view(), heatLevel: 3 });
  });

  it("sets the active agents from an agents frame and nothing else", () => {
    const v = view();
    applyViewFrame(v, { type: "agents", count: 30 });
    expect(v).toEqual({ ...view(), activeAgents: 30 });
    applyViewFrame(v, { type: "agents", count: 0 });
    expect(v).toEqual(view());
  });

  it.each([[-1], [1.5], ["3"], [null], [undefined], [Number.NaN]])("ignores an agents frame counting %j", (count) => {
    const v = view();
    applyViewFrame(v, { type: "agents", count });
    expect(v).toEqual(view());
  });

  it("sets the silence from a quiet frame and nothing else, and ignores one that says no boolean", () => {
    const v = view();
    applyViewFrame(v, { type: "quiet", quiet: true });
    expect(v).toEqual({ ...view(), isSilent: true });
    applyViewFrame(v, { type: "quiet", quiet: "no" });
    applyViewFrame(v, { type: "quiet" });
    expect(v.isSilent).toBe(true);
    applyViewFrame(v, { type: "quiet", quiet: false });
    expect(v).toEqual(view());
  });

  it("counts each finale", () => {
    const v = view();
    applyViewFrame(v, { type: "heat", level: 0, finale: true });
    applyViewFrame(v, { type: "heat", level: 0, finale: true });
    expect(v.heatFinales).toBe(2);
  });

  it("ignores a malformed frame", () => {
    const v = view();
    applyViewFrame(v, { type: "heat", level: 9, finale: false });
    applyViewFrame(v, { type: "paneMode", inCopyMode: "yes" });
    expect(v).toEqual(view());
  });

  it("does nothing for a view that is gone", () => {
    expect(() => applyViewFrame(undefined, { type: "heat", level: 1, finale: false })).not.toThrow();
  });
});

// The mark a kept cell reads to refuse a talk from a dead session (#3276, #3280).
const exitFrame = (ended?: boolean) => ({ type: "exit", exitCode: 137, ...(ended === undefined ? {} : { ended }) });

describe("the session-ended mark", () => {
  it("is set by an exit the server says ended the session", () => {
    const v = view();
    applySessionExit(v, exitFrame(true));
    expect(v).toEqual({ ...view(), sessionEnded: true });
  });

  // A start that failed after the session was announced carries no `ended` field.
  it.each([{ type: "error", message: "failed to start" }, { type: "error" }])("is set by an error frame (%j)", (frame) => {
    const v = view();
    applySessionExit(v, frame);
    expect(v.sessionEnded).toBe(true);
  });

  // A lost client leaves the agent running; a frame without the field never ends anything.
  it.each([exitFrame(false), exitFrame(), { type: "superseded" }, {}])("is not set by %j", (frame) => {
    const v = view();
    applySessionExit(v, frame);
    expect(v.sessionEnded).toBe(false);
  });

  it("is not cleared by a later exit that only lost the client", () => {
    const v = { ...view(), sessionEnded: true };
    applySessionExit(v, exitFrame(false));
    expect(v.sessionEnded).toBe(true);
  });

  it("is cleared by output, which only a running process sends", () => {
    const v = { ...view(), sessionEnded: true };
    applySessionOutput(v);
    expect(v).toEqual(view());
  });

  it("leaves an unmarked view as it was on output", () => {
    const v = view();
    applySessionOutput(v);
    expect(v).toEqual(view());
  });

  it("does nothing for a view that is gone", () => {
    expect(() => applySessionExit(undefined, exitFrame(true))).not.toThrow();
    expect(() => applySessionOutput(undefined)).not.toThrow();
  });
});
