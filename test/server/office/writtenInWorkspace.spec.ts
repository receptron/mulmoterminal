// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { writtenInWorkspace } from "../../../server/office/index.js";

// A cell in another directory can present a file under the workspace's artifacts, and so be one of
// a document's conversations. The office resumes a conversation in the workspace, where that one
// has no transcript, so it is never the conversation opening the document goes back to.

const WORKSPACE = path.resolve("/home/me/mulmoclaude");
const SESSION = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

describe("writtenInWorkspace", () => {
  it("knows nothing of a conversation that ran in another directory", async () => {
    expect(await writtenInWorkspace(SESSION, WORKSPACE, () => path.resolve("/home/me/git/repo"))).toBeNull();
  });

  it("knows nothing of a workspace conversation in which nothing was written", async () => {
    expect(await writtenInWorkspace(SESSION, WORKSPACE, () => WORKSPACE)).toBeNull();
  });
});
