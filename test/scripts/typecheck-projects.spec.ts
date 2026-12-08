// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";

// `yarn typecheck` runs one `vue-tsc -b` per project: one run over all of them outgrew Node's default heap.
const scripts: Record<string, string> = JSON.parse(readFileSync("package.json", "utf8")).scripts;

const referencedProjects = (): string[] => {
  const { config } = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  return config.references.map((reference: { path: string }) => reference.path.replace(/^\.\//, ""));
};

describe("yarn typecheck", () => {
  it("checks every project the root tsconfig.json references, each in its own vue-tsc -b", () => {
    const runs = scripts.typecheck.split(" && ").map((run) => run.trim());
    expect(runs).toEqual(referencedProjects().map((project) => `vue-tsc -b ${project}`));
  });

  it.each(["build", "prepack"])("is what %s type-checks with", (name) => {
    expect(scripts[name]).toMatch(/^yarn typecheck && /);
  });
});
