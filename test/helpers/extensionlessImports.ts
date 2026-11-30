import ts from "typescript";

// What plain Node's ESM loader can open by the name written. `.ts` is absent on purpose: the
// compiled output keeps the specifier as written, and there is no `.ts` beside it then.
const NODE_RESOLVABLE_EXTENSIONS = [".js", ".mjs", ".cjs", ".json"];

const isRelative = (specifier: string): boolean => specifier.startsWith("./") || specifier.startsWith("../");

const hasNodeResolvableExtension = (specifier: string): boolean => NODE_RESOLVABLE_EXTENSIONS.some((extension) => specifier.endsWith(extension));

/** Relative specifiers in `source` (static, re-export and dynamic `import()`) that plain Node ESM cannot resolve. */
export const extensionlessRelativeImports = (source: string): string[] =>
  ts
    .preProcessFile(source, true, true)
    .importedFiles.map((imported) => imported.fileName)
    .filter((specifier) => isRelative(specifier) && !hasNodeResolvableExtension(specifier));
