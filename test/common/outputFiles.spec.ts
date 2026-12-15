// The Outputs menu's pure rules (#4052): which names count, the order, the cap, the "new" dot, and
// reading the route's body.
import { describe, it, expect } from "vitest";
import {
  MAX_OUTPUT_FILES,
  hasUnseenOutput,
  isOutputName,
  newestOutputs,
  newestTime,
  outputFilesOf,
  outputsAnswerOf,
  type OutputFile,
} from "../../common/outputFiles";

const file = (path: string, mtimeMs: number): OutputFile => ({ path, mtimeMs });

describe("isOutputName", () => {
  it.each([
    ["clip.mp4", true],
    ["a", true],
    ["page.v2.html", true],
    [".DS_Store", false],
    [".partial.mp4", false],
    ["", false],
  ])("%j -> %j", (name, expected) => {
    expect(isOutputName(name)).toBe(expected);
  });
});

describe("newestOutputs", () => {
  it("puts the newest first", () => {
    expect(newestOutputs([file("/o/a", 1), file("/o/c", 3), file("/o/b", 2)]).map((f) => f.path)).toEqual(["/o/c", "/o/b", "/o/a"]);
  });

  it("breaks a tie by path, whatever order the folders were listed in", () => {
    const tied = [file("/o/b", 5), file("/p/a", 5), file("/o/a", 5)];
    expect(newestOutputs(tied).map((f) => f.path)).toEqual(["/o/a", "/o/b", "/p/a"]);
    expect(newestOutputs([...tied].reverse()).map((f) => f.path)).toEqual(["/o/a", "/o/b", "/p/a"]);
  });

  it("lists a file twice named only once", () => {
    expect(newestOutputs([file("/o/a", 1), file("/o/a", 1)])).toHaveLength(1);
  });

  it("keeps the newest MAX_OUTPUT_FILES by default", () => {
    const many = Array.from({ length: MAX_OUTPUT_FILES + 5 }, (_, i) => file(`/o/${String(i).padStart(3, "0")}`, i));
    const kept = newestOutputs(many);
    expect(kept).toHaveLength(MAX_OUTPUT_FILES);
    expect(kept[0]?.mtimeMs).toBe(MAX_OUTPUT_FILES + 4);
    expect(kept.at(-1)?.mtimeMs).toBe(5);
  });

  it.each([0, -3])("answers nothing for a cap of %j", (max) => {
    expect(newestOutputs([file("/o/a", 1)], max)).toEqual([]);
  });

  it("answers nothing for nothing", () => {
    expect(newestOutputs([])).toEqual([]);
  });

  it("does not reorder the list it was given", () => {
    const given = [file("/o/a", 1), file("/o/b", 2)];
    newestOutputs(given);
    expect(given.map((f) => f.path)).toEqual(["/o/a", "/o/b"]);
  });
});

describe("hasUnseenOutput", () => {
  it("is false before anything was seen: the first read is the baseline", () => {
    expect(hasUnseenOutput([file("/o/a", 9)], null)).toBe(false);
  });

  it("is true only for a file newer than the newest seen", () => {
    expect(hasUnseenOutput([file("/o/a", 9)], 8)).toBe(true);
    expect(hasUnseenOutput([file("/o/a", 9)], 9)).toBe(false);
    expect(hasUnseenOutput([file("/o/a", 7)], 9)).toBe(false);
    expect(hasUnseenOutput([], 0)).toBe(false);
  });
});

describe("newestTime", () => {
  it("is the largest time, or null for none", () => {
    expect(newestTime([file("/o/a", 3), file("/o/b", 7)])).toBe(7);
    expect(newestTime([])).toBeNull();
  });
});

describe("outputFilesOf", () => {
  it("reads the files of a well-formed body", () => {
    expect(outputFilesOf({ cwd: "/p", declared: true, files: [{ path: "/o/a.mp4", mtimeMs: 4 }] })).toEqual([{ path: "/o/a.mp4", mtimeMs: 4 }]);
  });

  it.each([null, undefined, 3, "x", [], {}, { files: "x" }, { files: null }])("answers nothing for %j", (body) => {
    expect(outputFilesOf(body)).toEqual([]);
  });

  it("drops each entry that is not a file", () => {
    const body = {
      files: [
        null,
        1,
        "x",
        { path: 3, mtimeMs: 1 },
        { path: "/a" },
        { path: "/b", mtimeMs: "1" },
        { path: "/c", mtimeMs: Number.NaN },
        { path: "/d", mtimeMs: Infinity },
        { path: "/e", mtimeMs: 2 },
      ],
    };
    expect(outputFilesOf(body)).toEqual([{ path: "/e", mtimeMs: 2 }]);
  });
});

describe("outputsAnswerOf", () => {
  it("takes a body that says whether outputs are declared and lists files", () => {
    expect(outputsAnswerOf({ cwd: "/w", declared: true, files: [{ path: "/w/out/a.mp4", mtimeMs: 1 }] })).toEqual({
      declared: true,
      files: [{ path: "/w/out/a.mp4", mtimeMs: 1 }],
    });
    expect(outputsAnswerOf({ declared: false, files: [] })).toEqual({ declared: false, files: [] });
  });

  // A truncated body reads as `{}`; taking it as an answer would set the seen baseline from nothing.
  it("refuses a body that is not an answer", () => {
    expect(outputsAnswerOf({})).toBeNull();
    expect(outputsAnswerOf(null)).toBeNull();
    expect(outputsAnswerOf("nope")).toBeNull();
    expect(outputsAnswerOf({ declared: "yes", files: [] })).toBeNull();
    expect(outputsAnswerOf({ declared: true })).toBeNull();
    expect(outputsAnswerOf({ declared: true, files: {} })).toBeNull();
  });
});
