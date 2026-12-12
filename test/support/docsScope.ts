import path from "node:path";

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

// A cheap necessary condition for importedDocsPaths (docsImports.ts) to find anything in a spec
// outside docs/ and plans/: a specifier resolving into the scope names "docs/", "plans/" or ".md"
// itself, unless it is spelled with an escape. Lets a spec that cannot import docs skip loading
// the TypeScript compiler, which every spec file would otherwise pay for in its own worker.
export const mayImportDocs = (source: string): boolean => /(docs|plans)[\\/]|\.md|\\[ux]/.test(source);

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
