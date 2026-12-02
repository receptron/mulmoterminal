// @vitest-environment node
import { describe, expect, it } from "vitest";
import { copiesToPrune, copyOfVersion, versionOfCopy } from "../../../server/office/versionCopies.js";

describe("versionOfCopy", () => {
  it.each([
    ["1.md", 1],
    ["12.markdown", 12],
    ["3.json", 3],
    ["0.md", 0],
    ["7", 7],
    ["4.tar.gz", 4],
  ])("reads %s as version %i", (name, n) => {
    expect(versionOfCopy(name)).toBe(n);
  });

  it.each(["", ".md", "doc.json", "doc.json.tmp", "01.md", "-1.md", "1e3.md", "1a.md", " 1.md", "x1.md", "9007199254740992.md", `${"9".repeat(400)}.md`])(
    "reads %j as no copy",
    (name) => {
      expect(versionOfCopy(name)).toBeNull();
    },
  );
});

describe("copyOfVersion", () => {
  it("finds a copy whatever its extension", () => {
    expect(copyOfVersion(["1.md", "2.markdown"], 1, ".markdown")).toBe("1.md");
    expect(copyOfVersion(["1.md", "2.markdown"], 2, ".markdown")).toBe("2.markdown");
  });

  it("prefers the current extension when one version has two copies, and is otherwise stable", () => {
    expect(copyOfVersion(["3.txt", "3.md"], 3, ".md")).toBe("3.md");
    expect(copyOfVersion(["3.md", "3.txt"], 3, ".txt")).toBe("3.txt");
    expect(copyOfVersion(["3.txt", "3.md"], 3, ".json")).toBe("3.md");
    expect(copyOfVersion(["3.md", "3.txt"], 3, ".json")).toBe("3.md");
  });

  it("answers null when the version has no copy, or among nothing", () => {
    expect(copyOfVersion(["1.md", "doc.json"], 2, ".md")).toBeNull();
    expect(copyOfVersion([], 1, ".md")).toBeNull();
    expect(copyOfVersion(["13.md"], 1, ".md")).toBeNull();
  });
});

describe("copiesToPrune", () => {
  it("keeps the copies of listed versions, whatever their extension, and removes the rest", () => {
    expect(copiesToPrune(["1.md", "2.markdown", "3.md"], new Set([2, 3]), ".markdown")).toEqual(["1.md"]);
  });

  it("removes anything that is not a copy", () => {
    expect(copiesToPrune(["doc.json.tmp", "01.md", "2.md"], new Set([1, 2]), ".md")).toEqual(["doc.json.tmp", "01.md"]);
  });

  it("removes everything when no version is kept, and nothing from an empty directory", () => {
    expect(copiesToPrune(["1.md", "2.md"], new Set(), ".md")).toEqual(["1.md", "2.md"]);
    expect(copiesToPrune([], new Set([1]), ".md")).toEqual([]);
  });

  it("keeps one copy of a version that has two: the current extension's, else the first by name", () => {
    expect(copiesToPrune(["1.md", "1.markdown"], new Set([1]), ".markdown")).toEqual(["1.md"]);
    expect(copiesToPrune(["1.md", "1.txt"], new Set([1]), ".json")).toEqual(["1.txt"]);
  });
});
