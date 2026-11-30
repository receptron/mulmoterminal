import ts from "typescript";

// Reports every `import.meta` whose meaning depends on how deep the file sits, so it would break when
// the module is compiled into a different directory. Stated as what is PERMITTED, and everything else
// is reported — an alias (`const m = import.meta`) included, since what it is used for is not followed.
// Permitted: `createRequire(import.meta.url)` (package lookup walks upward from any depth) unless it is
// called on the spot with a `../` path, `import.meta.resolve("<package>")`, and
// `new URL("./sibling", import.meta.url)`.

const isImportMeta = (node: ts.Node): node is ts.MetaProperty =>
  ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === "meta";

const isSiblingSpecifier = (node: ts.Expression | undefined): boolean => node !== undefined && ts.isStringLiteralLike(node) && /^\.\/[^/]+$/.test(node.text);

const climbsOnTheSpot = (createRequireCall: ts.CallExpression): boolean => {
  const outer = createRequireCall.parent;
  const target = ts.isCallExpression(outer) && outer.expression === createRequireCall ? outer.arguments[0] : undefined;
  return target !== undefined && ts.isStringLiteralLike(target) && target.text.startsWith("../");
};

const isPackageResolve = (access: ts.PropertyAccessExpression): boolean => {
  const call = access.parent;
  if (access.name.text !== "resolve" || !ts.isCallExpression(call) || call.expression !== access) return false;
  const [specifier] = call.arguments;
  return specifier !== undefined && ts.isStringLiteralLike(specifier) && !specifier.text.startsWith(".") && !specifier.text.startsWith("/");
};

const isPermitted = (meta: ts.MetaProperty): boolean => {
  const access = meta.parent;
  if (!ts.isPropertyAccessExpression(access) || access.expression !== meta) return false;
  if (isPackageResolve(access)) return true;
  if (access.name.text !== "url") return false;
  const consumer = access.parent;
  if (ts.isCallExpression(consumer) && ts.isIdentifier(consumer.expression) && consumer.expression.text === "createRequire") {
    return consumer.arguments.length === 1 && !climbsOnTheSpot(consumer);
  }
  if (ts.isNewExpression(consumer) && ts.isIdentifier(consumer.expression) && consumer.expression.text === "URL") {
    const [specifier, base] = consumer.arguments ?? [];
    return base === access && isSiblingSpecifier(specifier);
  }
  return false;
};

/** Every depth-dependent `import.meta` in `source`, as `<line>: <the line's text>`. */
export const climbingMetaUses = (source: string, fileName = "source.ts"): string[] => {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const lines = source.split("\n");
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (isImportMeta(node) && !isPermitted(node)) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
      found.push(`${line + 1}: ${(lines[line] ?? "").trim()}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};
