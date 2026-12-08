// @vitest-environment node
import { describe, expect, it } from "vitest";
import { artifactImageRelPath } from "../../../../server/backends/files/artifactImagePath.js";

describe("artifactImageRelPath", () => {
  it.each([
    ["test.png", "artifacts/images/test.png"],
    ["2026/12/a b.JPG", "artifacts/images/2026/12/a b.JPG"],
    ["clip.mp4", "artifacts/images/clip.mp4"],
    ["voice.m4a", "artifacts/images/voice.m4a"],
    ["drawing.svg", "artifacts/images/drawing.svg"],
    ["月次.webp", "artifacts/images/月次.webp"],
  ])("serves %s as %s", (rest, expected) => {
    expect(artifactImageRelPath(rest)).toBe(expected);
  });

  it.each([
    ["an empty tail", ""],
    ["a document", "notes.md"],
    ["a page", "page.html"],
    ["no extension", "README"],
    ["an extension only in the middle", "a.png.txt"],
    ["a climb", "../secret.png"],
    ["a climb in the middle", "2026/../../config/x.png"],
    ["a climb with a backslash", "..\\secret.png"],
    ["a backslash in a name", "a\\b.png"],
    ["a dot segment", "./a.png"],
    ["a dotfile", ".hidden.png"],
    ["a dot folder", ".git/a.png"],
    ["an empty segment", "2026//a.png"],
    ["a leading slash", "/etc/a.png"],
    ["a NUL", "a\0.png"],
  ])("refuses %s", (_label, rest) => {
    expect(artifactImageRelPath(rest)).toBeNull();
  });
});
