import { describe, it, expect } from "vitest";
import { OPENS_FILES } from "../../../plugins/editVideo/opensFiles";
import { TOOL_DEFINITION } from "../../../plugins/editVideo/toolDefinition";
import { checkVideoPath } from "../../../plugins/editVideo/videoPath";
import { buildEditVideoResult } from "../../../plugins/editVideo/execute";
import { opensFilesArguments, opensFilesProblem } from "../../../common/opensFiles";

// What the file tree offers to open in the video edit (#3840), held to the tool's own path check.
describe("editVideo's OPENS_FILES", () => {
  it("is a declaration the server accepts for this tool", () => {
    expect(opensFilesProblem(OPENS_FILES, TOOL_DEFINITION.parameters)).toBeNull();
  });

  it.each(OPENS_FILES.extensions)("names %s, which the tool takes as a video", (extension) => {
    expect(checkVideoPath(`/videos/talk${extension}`)).toEqual({ ok: true, videoPath: `/videos/talk${extension}` });
  });

  it("opens the whole video from the arguments a right-click sends", () => {
    const result = buildEditVideoResult(opensFilesArguments(OPENS_FILES, "/videos/talk.mp4"));
    expect(result.data?.videoPath).toBe("/videos/talk.mp4");
    expect(result.data?.wholeVideo).toBe(true);
  });
});
