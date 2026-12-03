import { describe, it, expect } from "vitest";
import { OPENS_FILES } from "../../../plugins/retouchPhoto/opensFiles";
import { TOOL_DEFINITION } from "../../../plugins/retouchPhoto/toolDefinition";
import { checkImagePath } from "../../../plugins/retouchPhoto/imagePath";
import { buildRetouchResult } from "../../../plugins/retouchPhoto/execute";
import { opensFilesArguments, opensFilesProblem } from "../../../common/opensFiles";

// What the file tree offers to open in the photo retouch (#3838). The declaration and the tool's own
// path check are two lists of the same thing, so each is held to the other here.
describe("retouchPhoto's OPENS_FILES", () => {
  it("is a declaration the server accepts for this tool", () => {
    expect(opensFilesProblem(OPENS_FILES, TOOL_DEFINITION.parameters)).toBeNull();
  });

  it.each(OPENS_FILES.extensions)("names %s, which the tool takes as a photo", (extension) => {
    expect(checkImagePath(`/photos/shot${extension}`)).toEqual({ ok: true, imagePath: `/photos/shot${extension}` });
  });

  it("leaves out an image the tool refuses", () => {
    expect(OPENS_FILES.extensions).not.toContain(".svg");
    expect(checkImagePath("/photos/logo.svg").ok).toBe(false);
  });

  it("draws a card from the arguments a right-click sends, with nothing adjusted", () => {
    const result = buildRetouchResult(opensFilesArguments(OPENS_FILES, "/photos/shot.jpg"));
    expect(result.data?.imagePath).toBe("/photos/shot.jpg");
    expect(result.message).toMatch(/^Showing \/photos\/shot\.jpg/);
  });
});
