// Pure rules for the npm link beside a cell's path: which package.json counts, which name in it is
// one npm could have published, and where that name lives on the registry and on npmjs.com.
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import { NPM_PAGE_PREFIX } from "../../common/npmPackage.js";

const NPM_NAME_MAX_LENGTH = 214;
// npm's rule for a new name's parts: lowercase, URL-safe, no leading dot or underscore.
const NPM_NAME_PART = /^[a-z0-9][a-z0-9._~-]*$/;

// A plain name, or `@scope/name` with exactly one slash.
function hasNpmNameShape(name: string): boolean {
  const parts = name.split("/");
  if (parts.length === 1) return NPM_NAME_PART.test(name);
  if (parts.length !== 2) return false;
  const [scope = "", pkg = ""] = parts;
  return scope.startsWith("@") && NPM_NAME_PART.test(scope.slice(1)) && NPM_NAME_PART.test(pkg);
}

export const isNpmName = (name: unknown): name is string => typeof name === "string" && name.length <= NPM_NAME_MAX_LENGTH && hasNpmNameShape(name);

/** The name a parsed package.json could be published under, or null for a private or nameless one. */
export function publishableNameOf(pkg: unknown): string | null {
  if (!isRecord(pkg) || pkg.private === true) return null;
  return isNpmName(pkg.name) ? pkg.name : null;
}

/** `dir` and its ancestors up to the repository root (the first holding `.git`), nearest first.
 *  Outside any repository only `dir` itself, so nothing above a project is ever read. */
export function packageJsonDirs(dir: string, isRepoRoot: (dir: string) => boolean): string[] {
  const dirs: string[] = [];
  const climb = (current: string): string[] | null => {
    dirs.push(current);
    if (isRepoRoot(current)) return dirs;
    const parent = path.dirname(current);
    return parent === current ? null : climb(parent);
  };
  return climb(dir) ?? [dir];
}

// The latest version's manifest: small, and it carries the `repository` the link is checked against.
// A scope's slash is escaped: the registry reads `@scope%2fname` as one package.
export const registryUrlOf = (name: string): string => `https://registry.npmjs.org/${name.replace("/", "%2f")}/latest`;

export const npmPageUrlOf = (name: string): string => `${NPM_PAGE_PREFIX}${name}`;
