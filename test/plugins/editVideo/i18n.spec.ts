import { describe, it, expect } from "vitest";
import { EDIT_VIDEO_MESSAGES } from "../../../plugins/editVideo/i18n";

/** Every string in a message tree. */
const strings = (tree: unknown): string[] => {
  if (typeof tree === "string") return [tree];
  if (tree === null || typeof tree !== "object") return [];
  return Object.values(tree).flatMap(strings);
};

// The words chosen for what the card edits: the text over the video is titles and any on-screen text, not only
// subtitles; the whole plan is "the edit", never "a clip", which is one kept part of the source.
describe("editVideo's words", () => {
  it("calls the timed text 텍스트 in Korean, never 자막 (subtitles)", () => {
    const korean = EDIT_VIDEO_MESSAGES.ko.editVideo;
    const timedText = [korean.texts, korean.noTexts, ...strings(korean.textEditor)];
    expect(timedText.filter((each) => each.includes("자막"))).toEqual([]);
    expect(korean.textEditor.row).toContain("텍스트");
  });

  it("calls the plan the edit in Chinese, never 剪辑 / 剪輯, which also reads as one clip", () => {
    expect(strings(EDIT_VIDEO_MESSAGES["zh-CN"]).filter((each) => each.includes("剪辑"))).toEqual([]);
    expect(strings(EDIT_VIDEO_MESSAGES["zh-TW"]).filter((each) => each.includes("剪輯"))).toEqual([]);
    expect(EDIT_VIDEO_MESSAGES["zh-CN"].editVideo.send).toContain("编辑");
    expect(EDIT_VIDEO_MESSAGES["zh-TW"].editVideo.send).toContain("編輯");
  });
});
