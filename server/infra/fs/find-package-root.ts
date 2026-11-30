import path from "node:path";

/** The name in our own package.json; a directory whose package.json says anything else is not the root. */
export const PACKAGE_NAME = "mulmoterminal";

/** Reads the `name` of the package.json in `dir`, or null when there is none or it is unreadable. */
export type ReadPackageName = (dir: string) => string | null;

/** The nearest directory at or above `startDir` whose package.json is ours. Throws when none is. */
export function findPackageRoot(startDir: string, readPackageName: ReadPackageName): string {
  const visit = (dir: string): string => {
    if (readPackageName(dir) === PACKAGE_NAME) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`no package.json named "${PACKAGE_NAME}" at or above ${startDir}`);
    return visit(parent);
  };
  return visit(path.resolve(startDir));
}
