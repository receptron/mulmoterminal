// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";

// `yarn typecheck` runs one `vue-tsc -b` per project: one run over all of them outgrew Node's default heap.
const scripts: Record<string, string> = JSON.parse(readFileSync("package.json", "utf8")).scripts;

const projectPath = (configPath: string): string => configPath.replace(/^\.\//, "");

const referencedProjects = (): string[] => {
  const { config } = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  return config.references.map((reference: { path: string }) => projectPath(reference.path));
};

// Each run of the script as the project it checks, or the whole run when it is not `vue-tsc -b <project>`.
const checkedProjects = (script: string): string[] =>
  script.split("&&").map((part) => {
    const run = part.trim();
    const match = /^vue-tsc\s+-b\s+(\S+)$/.exec(run);
    return match ? projectPath(match[1]) : run;
  });

describe("yarn typecheck", () => {
  it("checks every project the root tsconfig.json references, each in its own vue-tsc -b", () => {
    expect(checkedProjects(scripts.typecheck)).toEqual(referencedProjects());
  });

  it.each(["build", "prepack"])("is what %s type-checks with", (name) => {
    // npm run, not yarn: npm pack and npm publish run prepack, and npm is there wherever node is.
    expect(scripts[name]).toMatch(/^npm run typecheck\s*&&/);
  });
});
