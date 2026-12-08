// Which projects `yarn typecheck` checks: every path the root tsconfig.json references. Read from
// that file rather than listed here, so adding a project there is still all it takes (CLAUDE.md).

const describe = (value) => {
  if (value === null) return "null";
  return Array.isArray(value) ? "an array" : typeof value;
};

const referencePath = (reference, index) => {
  const refPath = reference !== null && typeof reference === "object" ? reference.path : undefined;
  if (typeof refPath !== "string" || refPath.trim() === "") {
    throw new Error(`tsconfig.json references[${index}] has no path`);
  }
  return refPath;
};

/** The referenced project paths of a parsed root tsconfig, in order. Throws when there are none. */
export function referencedProjects(rootConfig) {
  const references = rootConfig !== null && typeof rootConfig === "object" ? rootConfig.references : undefined;
  if (!Array.isArray(references)) {
    throw new Error(`tsconfig.json references is ${describe(references)}, not a list of projects`);
  }
  if (references.length === 0) {
    throw new Error("tsconfig.json references no projects, so there is nothing to type-check");
  }
  return references.map(referencePath);
}
