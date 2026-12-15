// @vitest-environment node
import path from "node:path";
import { describe, it, expect } from "vitest";

import { relativizeSpreadsheetPaths, toolArgsForDispatch } from "../../../server/mcp/spreadsheet-path-args.js";

const ROOT = path.join(path.sep, "ws", "artifacts");
const inside = (...segments: string[]) => path.join(ROOT, ...segments);
const root = () => ROOT;
const OUTSIDE = path.join(path.sep, "elsewhere", "artifacts", "spreadsheets", "a.json");

describe("relativizeSpreadsheetPaths — what it rewrites", () => {
  it("the workbook to edit", () => {
    expect(relativizeSpreadsheetPaths({ path: inside("spreadsheets", "2026", "a.json"), edits: [] }, root)).toEqual({
      path: "artifacts/spreadsheets/2026/a.json",
      edits: [],
    });
  });

  it("the workbook to open", () => {
    expect(relativizeSpreadsheetPaths({ xlsx: { file: inside("uploads", "b.xlsx"), sheet: "S" } }, root)).toEqual({
      xlsx: { file: "artifacts/uploads/b.xlsx", sheet: "S" },
    });
  });

  it("every export target", () => {
    const args = { export: [{ file: inside("out", "a.csv"), sheet: "S" }, { file: "artifacts/out/b.xlsx" }] };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual({ export: [{ file: "artifacts/out/a.csv", sheet: "S" }, { file: "artifacts/out/b.xlsx" }] });
  });
});

describe("relativizeSpreadsheetPaths — what it leaves alone", () => {
  it("a path that is already relative", () => {
    const args = { path: "artifacts/spreadsheets/a.json" };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
  });

  it("an absolute path outside the artifacts root, for the package to refuse", () => {
    expect(relativizeSpreadsheetPaths({ path: OUTSIDE, export: [{ file: OUTSIDE }] }, root)).toEqual({ path: OUTSIDE, export: [{ file: OUTSIDE }] });
  });

  it("the root itself", () => {
    expect(relativizeSpreadsheetPaths({ path: ROOT }, root)).toEqual({ path: ROOT });
  });

  it("cell values that look like paths", () => {
    const args = { title: "T", sheets: [{ name: "S", data: [[{ v: inside("a.json") }]] }] };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "artifacts/a.json"],
    ["an array", [inside("a.json")]],
  ])("arguments that are %s", (_label, args) => {
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
  });

  it.each([
    ["a non-string path", { path: 42 }],
    ["an xlsx that is not an object", { xlsx: "b.xlsx" }],
    ["an xlsx without a file", { xlsx: { sheet: "S" } }],
    ["an export that is not an array", { export: { file: inside("a.csv") } }],
    ["export entries of the wrong shape", { export: [null, "a.csv", { file: 3 }] }],
  ])("%s", (_label, args) => {
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
  });

  it("does not change the arguments it was given", () => {
    const args = { path: inside("a.json"), export: [{ file: inside("b.csv") }] };
    const before = structuredClone(args);
    relativizeSpreadsheetPaths(args, root);
    expect(args).toEqual(before);
  });
});

describe("relativizeSpreadsheetPaths — asking for the root", () => {
  const unavailable = () => {
    throw new Error("artifacts backend not initialised");
  };

  it("does not, when no argument is absolute", () => {
    const args = { title: "T", path: "artifacts/a.json", export: [{ file: "artifacts/b.csv" }] };
    expect(relativizeSpreadsheetPaths(args, unavailable)).toEqual(args);
  });

  it("does, for an absolute one", () => {
    expect(() => relativizeSpreadsheetPaths({ path: inside("a.json") }, unavailable)).toThrow("artifacts backend not initialised");
  });
});

describe("toolArgsForDispatch", () => {
  it("rewrites the spreadsheet tool's paths", () => {
    expect(toolArgsForDispatch("presentSpreadsheet", { path: inside("a.json") }, () => ROOT)).toEqual({ path: "artifacts/a.json" });
  });

  it("passes any other tool's arguments through untouched, without asking for the root", () => {
    const args = { path: inside("a.md") };
    const root = () => {
      throw new Error("the root was asked for");
    };
    expect(toolArgsForDispatch("presentDocument", args, root)).toBe(args);
  });
});
