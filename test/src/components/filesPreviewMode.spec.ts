import { describe, it, expect } from "vitest";
import { previewsPastEditCap, staysOnSameFile, restoresPreview, type RememberedView, type ReopenedFile } from "../../../src/components/filesPreviewMode";
import type { FilePreviewKind } from "../../../src/components/filePreviewKind";

// #2137. The Files pane remembers the file it had open; these two say when it may also come back
// in the Markdown preview it was left in. Both directions matter equally: forgetting the mode is
// the bug being fixed, and keeping one it should not is a preview iframe over a file with no way
// back to the editor.
describe("staysOnSameFile", () => {
  it("says yes when the same file is re-read", () => {
    expect(staysOnSameFile("docs/plan.md", "docs/plan.md")).toBe(true);
  });

  it.each([
    ["another markdown file", "docs/plan.md", "docs/other.md"],
    ["a file that is not markdown", "docs/plan.md", "src/main.ts"],
    ["the first file of the session", null, "docs/plan.md"],
  ])("says no when the pane is opening %s", (_case, openPath, nextPath) => {
    expect(staysOnSameFile(openPath, nextPath)).toBe(false);
  });
});

describe("restoresPreview", () => {
  const remembered: RememberedView = { path: "docs/plan.md", showPreview: true };
  const markdown: ReopenedFile = { openPath: "docs/plan.md", previewable: true, unpreviewable: false };

  it("comes back in Preview over the file it was remembered for", () => {
    expect(restoresPreview(remembered, markdown)).toBe(true);
  });

  it.each<[string, RememberedView, ReopenedFile]>([
    ["the pane was left in the editor", { path: "docs/plan.md", showPreview: false }, markdown],
    ["nothing was remembered about the mode", { path: "docs/plan.md" }, markdown],
    // "Nothing was open" is no longer a case: a remembered tab always names its file (#2267).
    ["the read did not land", remembered, { openPath: null, previewable: false, unpreviewable: false }],
    ["another request took the pane", remembered, { openPath: "src/main.ts", previewable: false, unpreviewable: false }],
    ["the path is no longer markdown", remembered, { openPath: "docs/plan.md", previewable: false, unpreviewable: false }],
    ["the server will not serve it as text", remembered, { openPath: "docs/plan.md", previewable: true, unpreviewable: true }],
  ])("falls back to the editor when %s", (_case, state, reopened) => {
    expect(restoresPreview(state, reopened)).toBe(false);
  });
});

// #4033. A file over the edit cap keeps a Preview only where that Preview is served as bytes.
describe("previewsPastEditCap", () => {
  it.each<FilePreviewKind>(["html", "svg"])("keeps the %s Preview, which no size cap stops", (kind) => {
    expect(previewsPastEditCap(kind)).toBe(true);
  });

  it.each<FilePreviewKind | null>(["markdown", "table", "json", "gatecrasher", null])(
    "drops %s, rendered from text the server refuses past the cap",
    (kind) => {
      expect(previewsPastEditCap(kind)).toBe(false);
    },
  );
});
