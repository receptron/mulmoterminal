import { describe, it, expect } from "vitest";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";
import { isVideoEditData } from "../../../plugins/editVideo/editData";
import { videoEditIdentity } from "../../../plugins/editVideo/identity";
import { TOOL_DEFINITION } from "../../../plugins/editVideo/toolDefinition";
import { checkVideoPath } from "../../../plugins/editVideo/videoPath";
import { MAX_PATH_LENGTH } from "../../../plugins/retouchPhoto/imagePath";

// The definition goes out with the tool list on every turn, so its size is held where a reviewer sees it grow.
const DEFINITION_BUDGET_CHARS = 5000;

describe("buildEditVideoResult", () => {
  it("gives a card the stored-format guard accepts when a text's and the note's 500th character is a space", () => {
    const spaced = `${"a".repeat(499)} ${"b".repeat(50)}`;
    const { data } = buildEditVideoResult({
      videoPath: "/v/talk.mp4",
      note: spaced,
      clips: [{ start: 0, end: 1 }],
      texts: [{ text: spaced, start: 0, end: 1 }],
    });
    expect(isVideoEditData(data)).toBe(true);
  });

  it("draws a card and tells the agent what it shows, what it dropped and what is never seen", () => {
    const result = buildEditVideoResult({
      videoPath: "/v/talk.mp4",
      note: " a shorter talk ",
      clips: [
        { start: 12, end: 40 },
        { start: 60, end: 90, speed: 2 },
        { start: 5, end: 1 },
      ],
      texts: [
        { text: "Welcome", start: 0, end: 3, position: "top" },
        { text: "Late", start: 50, end: 52 },
      ],
    });
    expect(result.data).toEqual(result.jsonData);
    expect(result.data).toMatchObject({ videoPath: "/v/talk.mp4", note: "a shorter talk" });
    expect(isVideoEditData(result.data)).toBe(true);
    expect(result.message).toBe(
      "Showing the edit of /v/talk.mp4: 2 clips, 0:43.0 in all, 2 timed texts. " +
        "Not used: clip 3 dropped: it ends at 1 s, not after its start at 5 s. Not seen: text 2 starts at or after the edit ends at 0:43.0.",
    );
    expect(videoEditIdentity(result)).toBe("/v/talk.mp4");
  });

  it("counts a text starting exactly where the edit ends as never seen, and one just before it as seen", () => {
    const clips = [{ start: 0, end: 10 }];
    const atEnd = buildEditVideoResult({ videoPath: "/v/a.mp4", clips, texts: [{ text: "x", start: 10, end: 11 }] });
    expect(atEnd.message).toContain("Not seen: text 1 starts at or after the edit ends at 0:10.0.");
    const justBefore = buildEditVideoResult({ videoPath: "/v/a.mp4", clips, texts: [{ text: "x", start: 9.9, end: 11 }] });
    expect(justBefore.message).not.toContain("Not seen");
  });

  it("says one clip and one text in the singular", () => {
    const result = buildEditVideoResult({ videoPath: "/v/a.webm", clips: [{ start: 0, end: 1 }], texts: [{ text: "x", start: 0, end: 1 }] });
    expect(result.message).toBe("Showing the edit of /v/a.webm: 1 clip, 0:01.0 in all, 1 timed text.");
  });

  it.each([
    undefined,
    "x",
    { videoPath: "/v/a.mp4", clips: [] },
    { videoPath: "/v/a.mp4", clips: null },
    { videoPath: "a.mp4", clips: [{ start: 0, end: 1 }] },
  ])("draws no card for %j, and says why", (args) => {
    const result = buildEditVideoResult(args);
    expect(result.data).toBeUndefined();
    expect(result.message).toMatch(/videoPath|No usable clip/);
  });
});

describe("checkVideoPath", () => {
  it.each(["/v/a.mp4", "/v/a.MOV", "~/v/a.webm", "C:\\v\\a.mp4"])("accepts %s", (path) => {
    expect(checkVideoPath(path)).toEqual({ ok: true, videoPath: path });
  });

  it.each(["/v/a.mkv", "/v/a.avi", "/v/a.png", "/v/a"])("refuses %s, which the Canvas cannot play", (path) => {
    expect(checkVideoPath(path)).toEqual({ ok: false, message: `Not a video the Canvas can play (MP4, WebM, MOV): ${path}` });
  });

  it("refuses a relative path, nothing, and a path longer than any file system opens", () => {
    expect(checkVideoPath("v/a.mp4")).toEqual({ ok: false, message: "`videoPath` must be absolute (or start with ~/): v/a.mp4" });
    expect(checkVideoPath("  ")).toEqual({ ok: false, message: "`videoPath` is required." });
    const atLimit = `/${"v".repeat(MAX_PATH_LENGTH - "/.mp4".length)}.mp4`;
    expect(checkVideoPath(atLimit).ok).toBe(true);
    expect(checkVideoPath(`/v${atLimit}`)).toEqual({ ok: false, message: `\`videoPath\` is longer than ${MAX_PATH_LENGTH} characters.` });
  });
});

// #3840: no clips at all asks for the whole video, which the card measures; an empty list is still a mistake.
describe("buildEditVideoResult — the whole video", () => {
  it("draws the whole video as one stand-in clip, marked for the card to measure, and says so", () => {
    const result = buildEditVideoResult({ videoPath: "/v/a.mp4" });
    expect(result.data).toEqual({ videoPath: "/v/a.mp4", clips: [{ start: 0, end: 86_400, speed: 1 }], texts: [], wholeVideo: true });
    expect(isVideoEditData(result.data)).toBe(true);
    expect(result.message).toBe("Showing the edit of /v/a.mp4: the whole video as one clip (the card reads its length), 0 timed texts.");
  });

  it("keeps texts and the note beside the whole video", () => {
    const result = buildEditVideoResult({ videoPath: "/v/a.mp4", note: "Titles", texts: [{ text: "Hi", start: 0, end: 2 }] });
    expect(result.data?.texts).toHaveLength(1);
    expect(result.data?.note).toBe("Titles");
    expect(result.data?.wholeVideo).toBe(true);
  });

  it("does not mark an edit with clips of its own", () => {
    expect(buildEditVideoResult({ videoPath: "/v/a.mp4", clips: [{ start: 0, end: 1 }] }).data).not.toHaveProperty("wholeVideo");
  });

  it("asks only for the path now", () => {
    expect(TOOL_DEFINITION.parameters?.required).toEqual(["videoPath"]);
  });
});

describe("TOOL_DEFINITION", () => {
  it("stays small, since it is sent with the tool list every turn", () => {
    expect(JSON.stringify(TOOL_DEFINITION).length).toBeLessThan(DEFINITION_BUDGET_CHARS);
  });
});
