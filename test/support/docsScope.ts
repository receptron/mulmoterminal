import path from "node:path";
import ts from "typescript";

// The same paths `.github/actions/changed-scope` treats as "only docs changed". The two must
// agree: a file this misses lets a spec that reads it skip on the very PR that changed it.
export const DOCS_SCOPE_PATTERN = /^(docs\/|plans\/)|\.md$/;

const EXCLUDED_SEGMENTS: ReadonlySet<string> = new Set(["node_modules", ".git"]);

export const isDocsScopePath = (repoRelative: string): boolean => DOCS_SCOPE_PATTERN.test(repoRelative);

// undefined for anything outside the repository, or inside a tree no pull request changes.
export const toRepoRelative = (absolute: string, repoRoot: string): string | undefined => {
  const relative = path.relative(repoRoot, absolute);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  const segments = relative.split(path.sep);
  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return undefined;
  return segments.join("/");
};

export const docsScopeRelative = (absolute: string, repoRoot: string): string | undefined => {
  const relative = toRepoRelative(absolute, repoRoot);
  return relative !== undefined && isDocsScopePath(relative) ? relative : undefined;
};

// TypeScript's own scanner, not a pattern: it skips strings and comments and reads every shape
// of import — multi-line, re-export, side-effect, dynamic. In a .vue file it also reads template
// text that looks like an import, which can only over-include.
export const relativeImportSpecifiers = (source: string): string[] =>
  ts
    .preProcessFile(source, true, true)
    .importedFiles.map((imported) => imported.fileName)
    .filter((specifier) => specifier.startsWith("./") || specifier.startsWith("../"))
    .map((specifier) => specifier.split("?")[0] ?? specifier);

export const importedDocsPaths = (source: string, fileAbsolute: string, repoRoot: string): string[] =>
  relativeImportSpecifiers(source)
    .map((specifier) => docsScopeRelative(path.resolve(path.dirname(fileAbsolute), specifier), repoRoot))
    .filter((relative): relative is string => relative !== undefined);

const SPEC_FILE = /\.spec\.[cm]?[jt]s$/;

export type SourceModule = { absolute: string; source: string };

// The trace sees a spec's own imports and every runtime fs read, but not a docs file imported by a
// module the spec imports (a helper, a component): such a module is reported instead.
export const docsImportingModules = (modules: readonly SourceModule[], repoRoot: string): string[] =>
  modules
    .filter((module) => !SPEC_FILE.test(module.absolute) && importedDocsPaths(module.source, module.absolute, repoRoot).length > 0)
    .map((module) => toRepoRelative(module.absolute, repoRoot) ?? module.absolute);

export const parseSpecList = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));

export type SpecVerdict = { kind: "ok" } | { kind: "unlisted-reader"; docsPaths: string[] } | { kind: "stale-entry" };

export const judgeSpec = (input: { isListed: boolean; docsPaths: readonly string[]; checkStale: boolean }): SpecVerdict => {
  if (input.docsPaths.length > 0 && !input.isListed) return { kind: "unlisted-reader", docsPaths: [...input.docsPaths].sort() };
  if (input.docsPaths.length === 0 && input.isListed && input.checkStale) return { kind: "stale-entry" };
  return { kind: "ok" };
};
