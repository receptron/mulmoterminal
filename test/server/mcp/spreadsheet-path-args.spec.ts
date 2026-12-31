// @vitest-environment node
import path from "node:path";
import { describe, it, expect } from "vitest";

import { TOOL_DEFINITION } from "@gui-chat-plugin/spreadsheet/core";
import { isRecord } from "../../../common/isRecord.js";
import {
  SPREADSHEET_FILE_ARGUMENTS,
  agentNarration,
  relativizeSpreadsheetPaths,
  spreadsheetNarration,
  toolArgsForDispatch,
} from "../../../server/mcp/spreadsheet-path-args.js";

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

  it.each(["csv", "json", "parquet"])("a sheet's %s source", (source) => {
    const args = {
      sheets: [
        { name: "S", [source]: { file: inside("uploads", `a.${source}`), header: true } },
        { name: "T", data: [[{ v: 1 }]] },
      ],
    };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual({
      sheets: [
        { name: "S", [source]: { file: `artifacts/uploads/a.${source}`, header: true } },
        { name: "T", data: [[{ v: 1 }]] },
      ],
    });
  });

  it("every export target", () => {
    const args = { export: [{ file: inside("out", "a.csv"), sheet: "S" }, { file: "artifacts/out/b.xlsx" }] };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual({ export: [{ file: "artifacts/out/a.csv", sheet: "S" }, { file: "artifacts/out/b.xlsx" }] });
  });

  it("the file to import as a dataset", () => {
    expect(relativizeSpreadsheetPaths({ data: { import: inside("uploads", "a.csv") } }, root)).toEqual({ data: { import: "artifacts/uploads/a.csv" } });
  });

  it("the dataset to show, and nothing else of its reference", () => {
    const show = { id: inside("id"), path: inside("data", "a.csv"), part: inside("part"), fieldOffset: 3 };
    expect(relativizeSpreadsheetPaths({ data: { show } }, root)).toEqual({ data: { show: { ...show, path: "artifacts/data/a.csv" } } });
  });

  it("the folder of datasets to list, and not its cursor", () => {
    expect(relativizeSpreadsheetPaths({ data: { list: inside("data"), cursor: inside("c") } }, root)).toEqual({
      data: { list: "artifacts/data", cursor: inside("c") },
    });
  });

  it("the artifacts root itself, as the folder to list", () => {
    expect(relativizeSpreadsheetPaths({ data: { list: ROOT } }, root)).toEqual({ data: { list: "artifacts" } });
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

  it("the root itself, where a file is named", () => {
    const args = { path: ROOT, data: { import: ROOT, show: { id: "i", path: ROOT } } };
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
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
    ["sheets that are not an array", { sheets: { csv: { file: inside("a.csv") } } }],
    ["sheet entries of the wrong shape", { sheets: [null, "S", { name: "S", csv: "a.csv" }, { name: "S", json: { file: 3 } }] }],
    ["a data argument that is not an object", { data: inside("a.csv") }],
    ["an import and a list that are not strings", { data: { import: 3, list: [inside("data")] } }],
    ["a show that is not an object", { data: { show: inside("a.csv") } }],
    ["a show without a path", { data: { show: { id: "i" } } }],
    ["a show whose path is not a string", { data: { show: { id: "i", path: 3 } } }],
    ["a dataset path outside the artifacts root", { data: { import: OUTSIDE, show: { id: "i", path: OUTSIDE }, list: OUTSIDE } }],
  ])("%s", (_label, args) => {
    expect(relativizeSpreadsheetPaths(args, root)).toEqual(args);
  });

  it("does not change the arguments it was given", () => {
    const args = { path: inside("a.json"), export: [{ file: inside("b.csv") }], data: { show: { id: "i", path: inside("c.csv") } } };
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
    const args = { title: "T", path: "artifacts/a.json", export: [{ file: "artifacts/b.csv" }], data: { import: "artifacts/a.csv", list: "artifacts" } };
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

// The schema marks a file by its key alone: `import` and `list` are the dataset argument's.
const FILE_KEYS = new Set(["file", "path", "import", "list"]);

// Every position in the package's schema that names a file, walked from the schema itself.
function fileArgumentsOf(schema: unknown, at: string): string[] {
  if (!isRecord(schema)) return [];
  const properties = isRecord(schema.properties) ? Object.entries(schema.properties) : [];
  const own = properties.flatMap(([key, child]) => [...(FILE_KEYS.has(key) ? [`${at}${key}`] : []), ...fileArgumentsOf(child, `${at}${key}.`)]);
  const items = schema.items === undefined ? [] : fileArgumentsOf(schema.items, `${at.replace(/\.$/, "")}[].`);
  const alternatives = ["anyOf", "oneOf", "allOf"].flatMap((key) =>
    Array.isArray(schema[key]) ? schema[key].flatMap((branch: unknown) => fileArgumentsOf(branch, at)) : [],
  );
  return [...own, ...items, ...alternatives];
}

describe("SPREADSHEET_FILE_ARGUMENTS", () => {
  it("names every file argument the package's schema has", () => {
    expect([...new Set(fileArgumentsOf(TOOL_DEFINITION.parameters, ""))].sort()).toEqual([...SPREADSHEET_FILE_ARGUMENTS].sort());
  });
});

describe("relativizeSpreadsheetPaths — a path not in normal form is left for the package to refuse", () => {
  it.each([
    ["a parent segment", path.join(ROOT, "tmp") + path.sep + ".." + path.sep + "report.csv"],
    ["a current-directory segment", ROOT + path.sep + "." + path.sep + "report.csv"],
    ["an empty segment", ROOT + path.sep + path.sep + "report.csv"],
    ["a trailing separator", inside("report.csv") + path.sep],
    ["a trailing slash", inside("report.csv") + "/"],
  ])("%s", (_label, malformed) => {
    expect(relativizeSpreadsheetPaths({ path: malformed, export: [{ file: malformed }] }, root)).toEqual({ path: malformed, export: [{ file: malformed }] });
  });

  it("but a name that only starts with two dots is a name", () => {
    expect(relativizeSpreadsheetPaths({ path: inside("..reports", "x.csv") }, root)).toEqual({ path: "artifacts/..reports/x.csv" });
  });
});

describe("spreadsheetNarration", () => {
  const saved = { data: { sheets: "artifacts/spreadsheets/2026/a.json" } };
  const where = `In the paths above, \`artifacts/\` is \`${ROOT}${path.sep}\`.`;

  it("keeps the package's text and appends the workbook's absolute path and the root", () => {
    const narration = 'Saved to artifacts/spreadsheets/2026/a.json (version v). S!A1 = [["artifacts/out/a.csv"]] Wrote artifacts/out/a.csv';
    expect(spreadsheetNarration(narration, saved, root)).toBe(`${narration}\nThe saved workbook is \`${inside("spreadsheets", "2026", "a.json")}\`. ${where}`);
  });

  it("only the root, when no workbook was saved", () => {
    expect(spreadsheetNarration("Refused: artifacts/x is not a workbook", {}, root)).toBe(`Refused: artifacts/x is not a workbook\n${where}`);
  });

  it.each([
    ["a saved path outside artifacts/", { data: { sheets: "elsewhere/a.json" } }],
    ["a saved path climbing out", { data: { sheets: "artifacts/../a.json" } }],
    ["a saved path that is not a string", { data: { sheets: 3 } }],
  ])("only the root, for %s", (_label, result) => {
    expect(spreadsheetNarration("Saved to artifacts/a.json", result, root)).toBe(`Saved to artifacts/a.json\n${where}`);
  });

  it("nothing, and no root asked for, when the reply names no artifact", () => {
    const unavailable = () => {
      throw new Error("artifacts backend not initialised");
    };
    expect(spreadsheetNarration("Rendered.", saved, unavailable)).toBe("Rendered.");
  });
});

describe("agentNarration", () => {
  it("appends for the spreadsheet tool, and rewrites in place for any other", () => {
    expect(agentNarration("presentSpreadsheet", "Saved to artifacts/a.json", {}, root)).toBe(
      `Saved to artifacts/a.json\nIn the paths above, \`artifacts/\` is \`${ROOT}${path.sep}\`.`,
    );
    expect(agentNarration("presentShapeScript", "Saved to artifacts/a.shape", {}, root)).toBe(`Saved to ${inside("a.shape")}`);
  });
});
