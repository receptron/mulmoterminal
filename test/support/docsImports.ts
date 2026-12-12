import path from "node:path";
import ts from "typescript";
import { docsScopeRelative, toRepoRelative } from "./docsScope";

// Apart from docsScope.ts because it loads the TypeScript compiler: the trace's setup file imports
// this only for a spec that mayImportDocs.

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
