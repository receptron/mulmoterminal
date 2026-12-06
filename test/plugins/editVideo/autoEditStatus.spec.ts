import { describe, it, expect } from "vitest";
import { isAutoEditStatus, isPending, type AutoEditStatus } from "../../../plugins/editVideo/autoEditStatus";

const RESULT = { clips: [{ start: 0, end: 2, speed: 1 }], sourceDuration_s: 3, fillerCuts: 0 };

describe("isAutoEditStatus", () => {
  it.each<[string, AutoEditStatus]>([
    ["none", { state: "none" }],
    ["queued", { state: "queued" }],
    ["running", { state: "running", step: "transcribing" }],
    ["needsModel", { state: "needsModel" }],
    ["unavailable", { state: "unavailable", missing: ["ffmpeg"] }],
    ["failed", { state: "failed", error: "boom" }],
    ["done", { state: "done", result: RESULT }],
    [
      "done with a transcript",
      { state: "done", result: { ...RESULT, transcriptPath: "/v/t.transcript.json", transcript: [{ start: 0, end: 1, text: "hi" }] } },
    ],
  ])("accepts %s", (_name, status) => {
    expect(isAutoEditStatus(status)).toBe(true);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a string", "done"],
    ["an unknown state", { state: "rendering" }],
    ["a running step it does not know", { state: "running", step: "rendering" }],
    ["missing commands that are not strings", { state: "unavailable", missing: [1] }],
    ["a failure without its error", { state: "failed" }],
    ["a result without clips", { state: "done", result: { sourceDuration_s: 3, fillerCuts: 0 } }],
    ["a clip with a time that is not finite", { state: "done", result: { ...RESULT, clips: [{ start: 0, end: Number.POSITIVE_INFINITY, speed: 1 }] } }],
    ["a negative time", { state: "done", result: { ...RESULT, clips: [{ start: -1, end: 2, speed: 1 }] } }],
    ["a count of fillers that is not a whole number", { state: "done", result: { ...RESULT, fillerCuts: 1.5 } }],
    ["a transcript path that is not a string", { state: "done", result: { ...RESULT, transcriptPath: 3 } }],
    ["transcript lines of the wrong shape", { state: "done", result: { ...RESULT, transcript: [{ text: "hi" }] } }],
  ])("refuses %s", (_name, value) => {
    expect(isAutoEditStatus(value)).toBe(false);
  });
});

describe("isPending", () => {
  it("is true only while the job is still to finish", () => {
    const states: AutoEditStatus[] = [
      { state: "none" },
      { state: "queued" },
      { state: "running", step: "cutting" },
      { state: "needsModel" },
      { state: "unavailable", missing: [] },
      { state: "failed", error: "" },
      { state: "done", result: RESULT },
    ];
    expect(states.filter(isPending).map((status) => status.state)).toEqual(["queued", "running"]);
  });
});
