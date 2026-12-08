// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";

import { referencedProjects } from "../../scripts/typecheck-projects.mjs";

describe("referencedProjects", () => {
  it("returns every referenced path, in order", () => {
    const config = { files: [], references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }] };
    expect(referencedProjects(config)).toEqual(["./tsconfig.app.json", "./tsconfig.node.json"]);
  });

  it("ignores the other keys of a reference", () => {
    expect(referencedProjects({ references: [{ path: "./a.json", prepend: true }] })).toEqual(["./a.json"]);
  });

  it.each([
    ["no config", undefined],
    ["null", null],
    ["a string", "tsconfig.json"],
    ["no references key", { files: [] }],
    ["references that are not a list", { references: { path: "./a.json" } }],
    ["references that are null", { references: null }],
  ])("refuses %s", (_label, config) => {
    expect(() => referencedProjects(config)).toThrow(/not a list of projects/);
  });

  it("refuses an empty list, which would check nothing and pass", () => {
    expect(() => referencedProjects({ references: [] })).toThrow(/nothing to type-check/);
  });

  it.each([
    ["a reference with no path", [{ path: "./a.json" }, {}], 1],
    ["a null reference", [null], 0],
    ["a bare string", ["./a.json"], 0],
    ["a path that is not a string", [{ path: 3 }], 0],
    ["an empty path", [{ path: "  " }], 0],
  ])("refuses %s, naming its index", (_label, references, index) => {
    expect(() => referencedProjects({ references })).toThrow(`references[${index}] has no path`);
  });
});

describe("the repo's typecheck", () => {
  it("checks every project the root tsconfig.json references", () => {
    const { config } = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
    expect(referencedProjects(config)).toEqual([
      "./tsconfig.app.json",
      "./tsconfig.node.json",
      "./tsconfig.server.json",
      "./tsconfig.test.json",
      "./tsconfig.test-server.json",
    ]);
  });

  it.each(["typecheck", "build", "prepack"])("runs it per project in %s, not one vue-tsc -b over all", (name) => {
    const scripts: Record<string, string> = JSON.parse(readFileSync("package.json", "utf8")).scripts;
    expect(scripts[name]).toMatch(/^node scripts\/typecheck\.mjs\b/);
    expect(scripts[name]).not.toMatch(/vue-tsc -b/);
  });
});
