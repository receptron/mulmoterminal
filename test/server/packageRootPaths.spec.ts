// @vitest-environment node
// Server code reaches the package's own files through packagePath(), never by climbing `..` from
// import.meta. The climb counts directories from THIS file, so it is right for the TypeScript
// source and wrong for the same module compiled one level deeper (#3677).
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { climbingMetaUses } from "../helpers/climbingMetaUses.js";
import { findPackageRoot, PACKAGE_NAME } from "../../server/infra/fs/find-package-root.js";
import { PACKAGE_ROOT, packagePath } from "../../server/infra/fs/package-root.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// Everything compiled or copied into build/ (#3677): the server imports from all three.
const SHIPPED_ROOTS = ["server", "common", "bin"];
const SOURCE_EXTENSIONS = [".ts", ".js", ".mjs"];
// The one module whose job is to start from its own location.
const RESOLVER = "server/infra/fs/package-root.ts";
// The CLI entry points run from bin/ itself and are never imported by the server, so build/ holds no
// copy of them that could resolve from the wrong depth. The last test below keeps that true.
const LAUNCHERS = ["bin/mulmoterminal.js", "bin/stop.js"];

const toRepoPath = (file: string): string => path.relative(ROOT, file).split(path.sep).join("/");

const isShippedSource = (name: string): boolean =>
  SOURCE_EXTENSIONS.some((extension) => name.endsWith(extension)) && !name.endsWith(".spec.ts") && !name.endsWith(".d.ts");

const shippedSourcesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : shippedSourcesUnder(full);
    return isShippedSource(entry.name) ? [full] : [];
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
  const lineNumbers = (source: string): string[] => climbingMetaUses(source).map((use) => use.split(":")[0] ?? "");

  it("permits package lookup and sibling URLs, however they are spaced", () => {
    const source = [
      "const require = createRequire(import.meta.url);",
      'createRequire(import.meta.url)("./sibling.json");',
      'new Worker(new URL("./worker.ts", import.meta.url));',
      "new URL('./a.js', import.meta.url)",
      'new URL( "./b.js" ,',
      "  import.meta.url )",
      'path.dirname(fileURLToPath(import.meta.resolve("@scope/pkg/view")));',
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
      'createRequire(import.meta.url)("../package.json");',
      "new URL(name, import.meta.url)",
      "new URL(import.meta.url)",
      'import.meta.resolve("../sibling.js")',
      "import.meta.resolve(name)",
    ].join("\n");
    expect(lineNumbers(source)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  });

  it("reports an alias, whatever it is later used for", () => {
    expect(lineNumbers("const m = import.meta;\npath.dirname(fileURLToPath(m.url));")).toEqual(["1"]);
    expect(lineNumbers("const { url } = import.meta;")).toEqual(["1"]);
  });

  it("reports a property access split across lines", () => {
    expect(lineNumbers("const d = import.meta\n  .dirname;")).toEqual(["1"]);
  });

  it("reports each use on a line that mixes a permitted form with another", () => {
    expect(climbingMetaUses("createRequire(import.meta.url); const d = import.meta.dirname;")).toHaveLength(1);
  });

  it("ignores import.meta inside strings and comments", () => {
    expect(climbingMetaUses('// import.meta.dirname\nconst s = "import.meta.url";')).toEqual([]);
  });

  it("returns nothing for source without import.meta", () => {
    expect(climbingMetaUses("")).toEqual([]);
    expect(climbingMetaUses('import path from "node:path";')).toEqual([]);
  });
});

describe("shipped sources", () => {
  const sources = SHIPPED_ROOTS.flatMap((root) => shippedSourcesUnder(path.join(ROOT, root)));
  const checked = sources.filter((file) => ![RESOLVER, ...LAUNCHERS].includes(toRepoPath(file)));

  it("has sources to check in every root", () => {
    SHIPPED_ROOTS.forEach((root) => expect(checked.some((file) => toRepoPath(file).startsWith(`${root}/`))).toBe(true));
  });

  it("reach package files through packagePath, not by climbing from import.meta", () => {
    const offenders = checked.flatMap((file) => climbingMetaUses(readFileSync(file, "utf8"), file).map((use) => `${toRepoPath(file)}:${use}`));
    expect(offenders).toEqual([]);
  });

  it("never import a launcher, so none of them is compiled to a different depth", () => {
    const launcherPaths = LAUNCHERS.map((launcher) => path.join(ROOT, launcher));
    const importers = sources.flatMap((file) =>
      ts
        .preProcessFile(readFileSync(file, "utf8"), true, true)
        .importedFiles.map((imported) => path.resolve(path.dirname(file), imported.fileName))
        .filter((target) => launcherPaths.includes(target) && !launcherPaths.includes(file))
        .map((target) => `${toRepoPath(file)} -> ${toRepoPath(target)}`),
    );
    expect(importers).toEqual([]);
  });
});
