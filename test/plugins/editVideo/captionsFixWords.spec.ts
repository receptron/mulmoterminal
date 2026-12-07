import { describe, expect, it } from "vitest";
import { FIX_REFUSALS, isCaptionsFix, isCaptionsFixAnswer, isCaptionsToFixAnswer, isChanged, type CaptionsToFix } from "../../../plugins/editVideo/captionsFix";

const captions: CaptionsToFix = {
  madeFrom: "m",
  cues: [{ start_s: 0, end_s: 1, text: "hi" }],
  telops: [{ start_s: 0, text: "big" }],
  topics: [{ start_s: 0, text: "intro" }],
};
const asRead = { madeFrom: "m", cues: ["hi"], telops: ["big"], topics: ["intro"] };

describe("captionsFix guards", () => {
  it("takes the words to fix, and none", () => {
    expect(isCaptionsToFixAnswer({ state: "ready", captions })).toBe(true);
    expect(isCaptionsToFixAnswer({ state: "none" })).toBe(true);
  });

  it.each([
    ["no state", { captions }],
    ["ready without words", { state: "ready" }],
    ["a caption without an end", { state: "ready", captions: { ...captions, cues: [{ start_s: 0, text: "hi" }] } }],
    ["a topic without words", { state: "ready", captions: { ...captions, topics: [{ start_s: 0 }] } }],
    ["no madeFrom", { state: "ready", captions: { ...captions, madeFrom: 1 } }],
    ["not an object", "ready"],
  ])("refuses words to fix with %s", (_name, value) => {
    expect(isCaptionsToFixAnswer(value)).toBe(false);
  });

  it("takes a fix of strings, and nothing else", () => {
    expect(isCaptionsFix(asRead)).toBe(true);
    expect(isCaptionsFix({ ...asRead, cues: [1] })).toBe(false);
    expect(isCaptionsFix({ ...asRead, topics: undefined })).toBe(false);
    expect(isCaptionsFix({ cues: [], telops: [], topics: [] })).toBe(false);
  });

  it("takes a saved answer with a status and every refusal reason, and nothing else", () => {
    expect(isCaptionsFixAnswer({ state: "saved", status: { state: "idle" } })).toBe(true);
    expect(FIX_REFUSALS.every((reason) => isCaptionsFixAnswer({ state: "refused", reason, error: "why" }))).toBe(true);
    expect(isCaptionsFixAnswer({ state: "saved", status: { state: "paused" } })).toBe(false);
    expect(isCaptionsFixAnswer({ state: "refused", reason: "tired", error: "why" })).toBe(false);
    expect(isCaptionsFixAnswer({ state: "refused", reason: "stale" })).toBe(false);
  });
});

describe("isChanged", () => {
  it("is false for the words as read, and true when any caption, telop or topic differs", () => {
    expect(isChanged(captions, asRead)).toBe(false);
    expect(isChanged(captions, { ...asRead, cues: ["hello"] })).toBe(true);
    expect(isChanged(captions, { ...asRead, telops: ["bigger"] })).toBe(true);
    expect(isChanged(captions, { ...asRead, topics: ["start"] })).toBe(true);
  });
});
