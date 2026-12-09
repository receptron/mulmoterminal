// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCS_SCOPE_PATTERN, docsScopeRelative, isDocsScopePath, judgeSpec, mayImportDocs, parseSpecList, toRepoRelative } from "./docsScope";
import { docsImportingModules, importedDocsPaths, relativeImportSpecifiers } from "./docsImports";
import { REPO_ROOT } from "./docsReadTrace";

const CODE_FILE = /\.(ts|vue|js|mjs)$/;
// The whole repository rather than a list of roots: a spec can import from any of them. Skipped:
// installed packages, build output, the Jekyll site, dot-directories (.git, .github, editors), and
// docs/ and plans/ themselves — a module there is a docs file, so importing it is already a finding.
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(["node_modules", "build", "dist", "dist-ssr", "_site"]);

const isSkippedDirectory = (name: string, absolute: string): boolean =>
  name.startsWith(".") || SKIPPED_DIRECTORIES.has(name) || isDocsScopePath(`${toRepoRelative(absolute, REPO_ROOT) ?? ""}/`);

const codeFilesUnder = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return isSkippedDirectory(entry.name, absolute) ? [] : codeFilesUnder(absolute);
    return entry.isFile() && CODE_FILE.test(entry.name) ? [absolute] : [];
  });
const root = path.join(path.sep, "repo");
const at = (...segments: string[]): string => path.join(root, ...segments);

describe("isDocsScopePath", () => {
  it.each(["docs/guide/en/index.md", "docs/facts.json", "plans/feat-x.md", "README.md", "server/skills/a/SKILL.md", "test/fixtures/x.md"])(
    "%s is in scope",
    (relative) => expect(isDocsScopePath(relative)).toBe(true),
  );
  it.each(["src/App.vue", "server/index.ts", "docsx/a.ts", "a/docs/b.ts", "x.mdx", "README.md.bak", "", "plans"])("%s is not", (relative) =>
    expect(isDocsScopePath(relative)).toBe(false),
  );
});

describe("toRepoRelative", () => {
  it("returns a forward-slash path inside the repo", () => expect(toRepoRelative(at("docs", "a.md"), root)).toBe("docs/a.md"));
  it.each([
    ["outside the repo", path.join(path.sep, "elsewhere", "a.md")],
    ["a sibling sharing the prefix", path.join(path.sep, "repo2", "a.md")],
    ["the root itself", root],
    ["node_modules", at("node_modules", "pkg", "README.md")],
    ["a nested node_modules", at("x", "node_modules", "README.md")],
    [".git", at(".git", "HEAD")],
  ])("is undefined for %s", (_label, absolute) => expect(toRepoRelative(absolute, root)).toBeUndefined());
});

describe("docsScopeRelative", () => {
  it("keeps a docs path", () => expect(docsScopeRelative(at("plans", "p.md"), root)).toBe("plans/p.md"));
  it("drops a code path", () => expect(docsScopeRelative(at("src", "a.ts"), root)).toBeUndefined());
  it("drops a markdown file outside the repo", () => expect(docsScopeRelative(path.join(path.sep, "tmp", "a.md"), root)).toBeUndefined());
});

describe("relativeImportSpecifiers", () => {
  it("finds static, side-effect, multi-line and re-export imports and drops the query", () => {
    const source = [
      'import a from "../a.md?raw";',
      "  import './b.css';",
      "import {",
      "  c,",
      '} from "../../c.md";',
      'export { d } from "./d";',
      'import e from "vue";',
    ].join("\n");
    expect(relativeImportSpecifiers(source)).toEqual(["../a.md", "./b.css", "../../c.md", "./d"]);
  });
  it("finds an import whose from clause is on its own line, and a dynamic import", () =>
    expect(relativeImportSpecifiers('import guide\n  from "./docs/a.md?raw";\nconst g = await import("../g.md");')).toEqual(["./docs/a.md", "../g.md"]));
  it("ignores an import in a comment", () => expect(relativeImportSpecifiers('// import a from "./a.md";\n/* import b from "./b.md" */')).toEqual([]));
  it("ignores an import written inside a string", () =>
    expect(relativeImportSpecifiers(`const s = 'import a from "../a.md";';\nconst t = "x import b from './b.md'";`)).toEqual([]));
  it("is empty for source with no imports", () => expect(relativeImportSpecifiers("const x = 1;")).toEqual([]));
  it("is empty for empty source", () => expect(relativeImportSpecifiers("")).toEqual([]));
});

describe("importedDocsPaths", () => {
  it("resolves against the importing file and keeps only docs paths", () => {
    const source = 'import t from "../../server/skills/s/t.md?raw";\nimport x from "./x";\nimport f from "../../docs/facts.json";';
    expect(importedDocsPaths(source, at("test", "src", "a.spec.ts"), root)).toEqual(["server/skills/s/t.md", "docs/facts.json"]);
  });
  it("ignores an import that climbs out of the repo", () =>
    expect(importedDocsPaths('import a from "../../../a.md";', at("test", "a.spec.ts"), root)).toEqual([]));
});

describe("docsImportingModules", () => {
  const importing = 'import guide from "../../docs/guide/a.md?raw";';
  it("reports a helper that imports a docs file", () =>
    expect(docsImportingModules([{ absolute: at("test", "helpers", "fixture.ts"), source: importing }], root)).toEqual(["test/helpers/fixture.ts"]));
  it("reports an application module that does", () =>
    expect(docsImportingModules([{ absolute: at("src", "a", "b.vue"), source: 'import t from "../../plans/p.md";' }], root)).toEqual(["src/a/b.vue"]));
  it("leaves a spec to the runtime trace", () =>
    expect(docsImportingModules([{ absolute: at("test", "x", "y.spec.ts"), source: importing }], root)).toEqual([]));
  it("passes a module importing only code", () =>
    expect(docsImportingModules([{ absolute: at("test", "helpers", "h.ts"), source: 'import x from "./x";' }], root)).toEqual([]));
  it("is empty for no modules", () => expect(docsImportingModules([], root)).toEqual([]));
});

const climbing = (levels: number): string => (levels === 0 ? "./" : "../".repeat(levels));

// Every specifier shape that resolves into the docs scope, from every depth a spec can sit at: the
// prefilter may only skip a source the TypeScript scan would find nothing in.
describe("mayImportDocs", () => {
  const SPEC_ROOTS = ["src", "test", "server", "bin"];
  const DEPTHS = [0, 1, 2, 3];
  const EXTRA_CLIMBS = [-1, 0, 1];
  const TARGETS = [
    "docs/x.ts",
    "plans/p.json",
    "docs/guide/a.md",
    "\\u0064ocs/x.ts",
    "pl\\x61ns/a",
    "x.m\\u0064",
    "a.md",
    "README.md?raw",
    "src/a.ts",
    "docs",
    "docs/",
    "plans",
    "DOCS/x",
    "a.MD",
    "docs.ts",
    "package.json",
  ];
  const FORMS = [
    (s: string) => `import a from "${s}";`,
    (s: string) => `import '${s}';`,
    (s: string) => `export { b } from "${s}";`,
    (s: string) => `const c = await import("${s}");`,
    (s: string) => `import d\n  from "${s}";`,
  ];
  const specFiles = SPEC_ROOTS.flatMap((specRoot) => DEPTHS.map((depth) => ({ depth, file: at(specRoot, ...Array(depth).fill("docs"), "t.spec.ts") })));
  const placed = specFiles.flatMap(({ depth, file }) => EXTRA_CLIMBS.map((extra) => ({ file, climb: climbing(depth + 1 + extra) })));
  const specifiers = placed.flatMap(({ file, climb }) => TARGETS.map((target) => ({ file, specifier: `${climb}${target}` })));
  const cases = specifiers.flatMap(({ file, specifier }) => FORMS.map((form) => ({ file, source: form(specifier) })));
  const missed = cases.filter(({ file, source }) => !mayImportDocs(source) && importedDocsPaths(source, file, root).length > 0);

  it("reaches the docs scope in many of the generated cases, so the property below is not vacuous", () =>
    expect(cases.filter(({ file, source }) => importedDocsPaths(source, file, root).length > 0).length).toBeGreaterThan(cases.length / 10));
  it("never skips a generated source that imports a docs path", () => expect(missed).toEqual([]));
  it.each(['import a from "./\\u0064ocs/x";', 'import a from "../a.md";', 'import a from "../../plans/p";'])("keeps %s", (source) =>
    expect(mayImportDocs(source)).toBe(true),
  );
  it.each(['import a from "./x";', 'import { b } from "vue";', ""])("skips %s", (source) => expect(mayImportDocs(source)).toBe(false));
});

describe("parseSpecList", () => {
  it("drops comments, blanks and surrounding space, and accepts CRLF", () =>
    expect(parseSpecList("# header\r\n\r\n  test/a.spec.ts  \r\ntest/b.spec.ts\n#x\n")).toEqual(["test/a.spec.ts", "test/b.spec.ts"]));
  it("is empty for an empty file", () => expect(parseSpecList("")).toEqual([]));
});

describe("judgeSpec", () => {
  it("passes a listed reader", () => expect(judgeSpec({ isListed: true, docsPaths: ["a.md"], checkStale: true })).toEqual({ kind: "ok" }));
  it("passes an unlisted spec that reads nothing", () => expect(judgeSpec({ isListed: false, docsPaths: [], checkStale: true })).toEqual({ kind: "ok" }));
  it("fails an unlisted reader, naming the paths sorted", () =>
    expect(judgeSpec({ isListed: false, docsPaths: ["b.md", "a.md"], checkStale: false })).toEqual({ kind: "unlisted-reader", docsPaths: ["a.md", "b.md"] }));
  it("fails a listed spec that reads nothing when stale entries are checked", () =>
    expect(judgeSpec({ isListed: true, docsPaths: [], checkStale: true })).toEqual({ kind: "stale-entry" }));
  it("passes that spec when they are not", () => expect(judgeSpec({ isListed: true, docsPaths: [], checkStale: false })).toEqual({ kind: "ok" }));
});

describe("the repository", () => {
  it("decides docs-only with the same pattern as the changed-scope action", () => {
    const action = fs.readFileSync(path.join(REPO_ROOT, ".github/actions/changed-scope/action.yml"), "utf8");
    expect(action).toContain(`grep -qvE '${DOCS_SCOPE_PATTERN.source.replaceAll("\\/", "/")}'`);
  });

  it("imports no docs file from any module a spec can import", () => {
    const modules = codeFilesUnder(REPO_ROOT).map((absolute) => ({ absolute, source: fs.readFileSync(absolute, "utf8") }));
    expect(docsImportingModules(modules, REPO_ROOT)).toEqual([]);
  });

  it("has no module the prefilter skips that imports a docs file", () => {
    const skipped = codeFilesUnder(REPO_ROOT).filter((absolute) => !mayImportDocs(fs.readFileSync(absolute, "utf8")));
    expect(skipped.filter((absolute) => importedDocsPaths(fs.readFileSync(absolute, "utf8"), absolute, REPO_ROOT).length > 0)).toEqual([]);
  });

  // An empty list would make the docs-only CI step run `yarn test` with no filter: the whole suite.
  it("lists at least one spec, and only spec files that exist", () => {
    const listed = parseSpecList(fs.readFileSync(path.join(REPO_ROOT, "test/docs-reading-specs.txt"), "utf8"));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((relative) => !relative.endsWith(".spec.ts") || !fs.existsSync(path.join(REPO_ROOT, relative)))).toEqual([]);
  });
});
