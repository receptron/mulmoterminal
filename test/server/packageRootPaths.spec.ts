// @vitest-environment node
// Server code reaches the package's own files through packagePath(), never by climbing `..` from
// import.meta. The climb counts directories from THIS file, so it is right for the TypeScript
// source and wrong for the same module compiled one level deeper (#3677).
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { climbingMetaUses } from "../helpers/climbingMetaUses.js";
import { findPackageRoot, PACKAGE_NAME } from "../../server/infra/fs/find-package-root.js";
import { PACKAGE_ROOT, packagePath } from "../../server/infra/fs/package-root.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHIPPED_ROOTS = ["server", "common"];
// The one module whose job is to start from its own location.
const RESOLVER = path.join("server", "infra", "fs", "package-root.ts");

const shippedSourcesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : shippedSourcesUnder(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".spec.ts") && !entry.name.endsWith(".d.ts") ? [full] : [];
  });

describe("findPackageRoot", () => {
  // Fixtures go through path.resolve, so they are absolute on Windows too (a drive letter is added).
  const P = (posixPath: string): string => path.resolve(posixPath);
  const names = (entries: Record<string, string>) => {
    const byDir = new Map(Object.entries(entries).map(([dir, name]) => [P(dir), name]));
    return (dir: string): string | null => byDir.get(dir) ?? null;
  };

  it("returns the start directory when its package.json is ours", () => {
    expect(findPackageRoot(P("/pkg"), names({ "/pkg": PACKAGE_NAME }))).toBe(P("/pkg"));
  });

  it("climbs past directories with no package.json, at any depth", () => {
    const read = names({ "/pkg": PACKAGE_NAME });
    expect(findPackageRoot(P("/pkg/server/infra/fs"), read)).toBe(P("/pkg"));
    expect(findPackageRoot(P("/pkg/build/server/infra/fs"), read)).toBe(P("/pkg"));
  });

  it("climbs past a package.json with another name", () => {
    expect(findPackageRoot(P("/pkg/plugins/a"), names({ "/pkg/plugins/a": "a-plugin", "/pkg": PACKAGE_NAME }))).toBe(P("/pkg"));
  });

  it("stops at the nearest of two packages named ours", () => {
    const read = names({ "/outer/node_modules/mulmoterminal": PACKAGE_NAME, "/outer": PACKAGE_NAME });
    expect(findPackageRoot(P("/outer/node_modules/mulmoterminal/server"), read)).toBe(P("/outer/node_modules/mulmoterminal"));
  });

  it("resolves a relative start directory", () => {
    const cwd = process.cwd();
    expect(findPackageRoot(".", (dir) => (dir === cwd ? PACKAGE_NAME : null))).toBe(cwd);
  });

  it("throws, naming the start, when no directory up to the filesystem root is ours", () => {
    expect(() => findPackageRoot(P("/a/b"), names({}))).toThrow(/at or above/);
    expect(() => findPackageRoot(P("/a/b"), names({ "/a": "someone-else" }))).toThrow(/at or above/);
  });
});

describe("PACKAGE_ROOT", () => {
  it("is this checkout", () => {
    expect(PACKAGE_ROOT).toBe(ROOT);
    expect(packagePath("server", "mcp", "bridge.mjs")).toBe(path.join(ROOT, "server", "mcp", "bridge.mjs"));
  });
});

describe("climbingMetaUses", () => {
  it("permits package resolution and sibling URLs", () => {
    const source = [
      "const require = createRequire(import.meta.url);",
      'new Worker(new URL("./worker.ts", import.meta.url));',
      "new URL('./a.js', import.meta.url)",
    ].join("\n");
    expect(climbingMetaUses(source)).toEqual([]);
  });

  it("reports every depth-dependent form", () => {
    const source = [
      'path.join(import.meta.dirname, "..", "blueprints")',
      'fileURLToPath(new URL("../../mcp/bridge.mjs", import.meta.url))',
      'new URL("./sub/x.js", import.meta.url)',
      "const here = path.dirname(fileURLToPath(import.meta.url));",
      "const file = import.meta.filename;",
    ].join("\n");
    expect(climbingMetaUses(source).map((line) => line.split(":")[0])).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("reports a line that mixes a permitted form with another use", () => {
    expect(climbingMetaUses("createRequire(import.meta.url); const d = import.meta.dirname;")).toHaveLength(1);
  });

  it("returns nothing for source without import.meta", () => {
    expect(climbingMetaUses("")).toEqual([]);
    expect(climbingMetaUses('import path from "node:path";')).toEqual([]);
  });
});

describe("shipped server and common sources", () => {
  const sources = SHIPPED_ROOTS.flatMap((root) => shippedSourcesUnder(path.join(ROOT, root))).filter((file) => path.relative(ROOT, file) !== RESOLVER);

  it("has sources to check", () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it("reach package files through packagePath, not by climbing from import.meta", () => {
    const offenders = sources.flatMap((file) => climbingMetaUses(readFileSync(file, "utf8")).map((use) => `${path.relative(ROOT, file)}:${use}`));
    expect(offenders).toEqual([]);
  });
});
