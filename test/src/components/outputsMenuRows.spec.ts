// What a row of the Outputs menu says (#4052): the kind's icon, the name, the folder and the age.
import { describe, it, expect } from "vitest";
import { outputIcon, outputRows } from "../../../src/components/outputsMenuRows";

describe("outputIcon", () => {
  it.each([
    ["/o/a.mp4", "movie"],
    ["/o/a.wav", "music_note"],
    ["/o/a.png", "image"],
    ["/o/a.pdf", "picture_as_pdf"],
    ["/o/a.html", "web"],
    ["/o/a.md", "article"],
    ["/o/a.svg", "image"],
    ["/o/a.csv", "table"],
    ["/o/a.json", "data_object"],
    ["/o/a.bin", "draft"],
    ["/o/noext", "draft"],
  ])("%s -> %s", (filePath, icon) => {
    expect(outputIcon(filePath)).toBe(icon);
  });
});

describe("outputRows", () => {
  const MINUTE_MS = 60_000;
  it("names the file, its folder and its age", () => {
    expect(outputRows([{ path: "/p/out/clip.mp4", mtimeMs: 0 }], 5 * MINUTE_MS)).toEqual([
      { path: "/p/out/clip.mp4", name: "clip.mp4", folder: "out", age: "5m ago", icon: "movie" },
    ]);
  });

  it("reads a Windows path the same way", () => {
    expect(outputRows([{ path: "C:\\p\\renders\\page.html", mtimeMs: 0 }], 0)[0]).toMatchObject({ name: "page.html", folder: "renders" });
  });

  it("gives a file at the root no folder", () => {
    expect(outputRows([{ path: "/clip.mp4", mtimeMs: 0 }], 0)[0]).toMatchObject({ name: "clip.mp4", folder: "" });
  });

  it("keeps the order it was given", () => {
    expect(
      outputRows(
        [
          { path: "/o/b", mtimeMs: 1 },
          { path: "/o/a", mtimeMs: 2 },
        ],
        2,
      ).map((row) => row.name),
    ).toEqual(["b", "a"]);
  });
});
