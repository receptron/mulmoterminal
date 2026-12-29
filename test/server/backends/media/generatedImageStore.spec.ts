// @vitest-environment node
import path from "node:path";
import { describe, it, expect } from "vitest";

import { generatedImageRelPath, saveFailureReason, saveGeneratedImage } from "../../../../server/backends/media/generatedImageStore.js";
import { generatedImageMessage } from "../../../../server/backends/media/image-gen.js";
import { absolutizeArtifactPaths } from "../../../../server/mcp/narration-artifact-paths.js";
import { artifactImageRelPath } from "../../../../server/backends/files/artifactImagePath.js";

const DECEMBER = new Date("2026-12-28T10:00:00Z");

describe("generatedImageRelPath", () => {
  it("partitions by UTC year and month and takes the extension from the MIME", () => {
    expect(generatedImageRelPath("image/png", DECEMBER, "abc")).toBe("images/2026/12/abc.png");
    expect(generatedImageRelPath("image/jpeg", new Date("2027-01-01T00:00:00Z"), "abc")).toBe("images/2027/01/abc.jpg");
  });

  // The folder is served at /artifacts/images/<rest>; a file saved under an extension that route
  // refuses would be on disk and missing from every document that names it.
  it.each(["image/png", "image/jpeg", "image/webp", "image/gif"])("writes %s under a name the artifacts image route serves", (mime) => {
    const rest = generatedImageRelPath(mime, DECEMBER, "abc").replace(/^images\//, "");
    expect(artifactImageRelPath(rest)).not.toBeNull();
  });
});

describe("saveGeneratedImage", () => {
  it("writes the decoded bytes and returns the workspace-relative path", async () => {
    const written: { rel: string; content: Uint8Array }[] = [];
    const saved = await saveGeneratedImage(Buffer.from("picture").toString("base64"), "image/png", {
      write: async (rel, content) => void written.push({ rel, content }),
      now: () => DECEMBER,
      id: () => "abc",
    });
    expect(saved).toBe("artifacts/images/2026/12/abc.png");
    expect(written).toHaveLength(1);
    expect(written[0]?.rel).toBe("images/2026/12/abc.png");
    expect(Buffer.from(written[0]?.content ?? []).toString()).toBe("picture");
  });
});

describe("saveFailureReason", () => {
  const PATH = "/Users/someone/ws/artifacts/images/2026/12/abc.png";
  const failure = (code: string) => Object.assign(new Error(`${code}: failed, open '${PATH}'`), { code });

  it.each([
    ["EACCES", "permission denied"],
    ["EPERM", "permission denied"],
    ["EROFS", "the disk is read-only"],
    ["ENOSPC", "the disk is full"],
    ["EDQUOT", "the disk quota is used up"],
  ])("says what %s means", (code, reason) => {
    expect(saveFailureReason(failure(code))).toBe(reason);
  });

  it.each([
    ["a code it does not know", failure("EIO")],
    ["an error with no code", new Error(`artifacts path escapes its root via symlink: ${PATH}`)],
    ["a thrown string", PATH],
    ["nothing", undefined],
    ["null", null],
  ])("gives one general reason, without the error's text, for %s", (_label, error) => {
    expect(saveFailureReason(error)).toBe("the file could not be written");
  });
});

describe("generatedImageMessage", () => {
  it("names the saved file first, then the caption", () => {
    expect(generatedImageMessage("a cat", undefined, { path: "artifacts/images/2026/12/abc.png" })).toBe(
      "Saved image to artifacts/images/2026/12/abc.png\nGenerated an image for: a cat",
    );
    expect(generatedImageMessage("a cat", "A tabby.", { path: "artifacts/images/2026/12/abc.png" })).toContain("\nA tabby.");
  });

  // The agent runs in a project cell, where a workspace-relative path names nothing: the broker
  // has to be able to find the path in this wording and make it absolute.
  it("is worded so the broker can make the path absolute", () => {
    const message = generatedImageMessage("a cat", undefined, { path: "artifacts/images/2026/12/abc.png" });
    // path.join: the broker writes the platform's separators, so Windows gets backslashes.
    const absolute = path.join("/ws/artifacts", "images", "2026", "12", "abc.png");
    expect(absolutizeArtifactPaths(message, () => "/ws/artifacts")).toContain(`Saved image to ${absolute}\n`);
  });

  it("says there is no file when the save failed, without claiming a path", () => {
    const message = generatedImageMessage("a cat", undefined, { error: "disk full" });
    expect(message).toContain("could not be saved to a file: disk full");
    expect(message).not.toContain("Saved image to");
  });
});
