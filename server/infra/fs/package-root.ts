// Where the package's own files are, whether this module runs from the TypeScript source or from
// compiled JS at a different depth: counting `..` from import.meta.url is right for only one of them.
import { readFileSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { findPackageRoot } from "./find-package-root.js";

const readPackageName = (dir: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
    return isRecord(parsed) && typeof parsed.name === "string" ? parsed.name : null;
  } catch {
    return null;
  }
};

/** The checkout (dev / a clone) or the package directory under node_modules (npm). */
export const PACKAGE_ROOT = findPackageRoot(import.meta.dirname, readPackageName);

/** A path inside the package, e.g. `packagePath("docs", "guide")`. */
export const packagePath = (...segments: string[]): string => path.join(PACKAGE_ROOT, ...segments);
