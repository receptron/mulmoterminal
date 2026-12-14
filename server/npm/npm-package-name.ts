// Pure rules for the npm link beside a cell's path: which package.json counts, which name in it is
// one npm could have published, and where that name lives on the registry and on npmjs.com.
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import { NPM_PAGE_PREFIX } from "../../common/npmPackage.js";

const NPM_NAME_MAX_LENGTH = 214;
// The subset of npm's rules this link supports: lowercase and URL-safe. An unscoped name may not
// start with a dot or underscore; a scoped one's second part may (npm accepts `@s/_p`).
const UNSCOPED_NAME = /^[a-z0-9][a-z0-9._~-]*$/;
const SCOPE_OR_SCOPED_PART = /^[a-z0-9._~-]+$/;
const RESERVED_NAMES: ReadonlySet<string> = new Set(["node_modules", "favicon.ico"]);
const PUBLIC_REGISTRY_ORIGIN = "https://registry.npmjs.org";

function isScopedPart(part: string): boolean {
  return SCOPE_OR_SCOPED_PART.test(part) && part !== "." && part !== "..";
}

// A plain name, or `@scope/name` with exactly one slash.
function hasNpmNameShape(name: string): boolean {
  const parts = name.split("/");
  if (parts.length === 1) return UNSCOPED_NAME.test(name) && !RESERVED_NAMES.has(name);
  if (parts.length !== 2) return false;
  const [scope = "", pkg = ""] = parts;
  return scope.startsWith("@") && isScopedPart(scope.slice(1)) && isScopedPart(pkg);
}

export const isNpmName = (name: unknown): name is string => typeof name === "string" && name.length <= NPM_NAME_MAX_LENGTH && hasNpmNameShape(name);

const isPublicRegistryUrl = (value: string): boolean => {
  try {
    return new URL(value).origin === PUBLIC_REGISTRY_ORIGIN;
  } catch {
    return false;
  }
};

// A package that says it publishes somewhere other than the public registry — by `registry`, by its
// scope's `@scope:registry`, or by restricting access to its organisation — is never asked about
// there: asking would hand an internal name to a public service. An `.npmrc` cannot be seen from here.
function targetsPublicRegistry(name: string, publishConfig: unknown): boolean {
  if (!isRecord(publishConfig)) return true;
  if (publishConfig.access === "restricted") return false;
  const scope = name.startsWith("@") ? name.split("/")[0] : undefined;
  const registries = [publishConfig.registry, scope ? publishConfig[`${scope}:registry`] : undefined];
  return registries.every((registry) => registry === undefined || (typeof registry === "string" && isPublicRegistryUrl(registry)));
}

/** The name a parsed package.json could be published under on the public registry, or null for a
 *  private (any truthy flag, as npm publish reads it), nameless, or privately published one. */
export function publishableNameOf(pkg: unknown): string | null {
  if (!isRecord(pkg) || pkg.private || !isNpmName(pkg.name)) return null;
  return targetsPublicRegistry(pkg.name, pkg.publishConfig) ? pkg.name : null;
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
export const registryUrlOf = (name: string): string => `${PUBLIC_REGISTRY_ORIGIN}/${name.replace("/", "%2f")}/latest`;

export const npmPageUrlOf = (name: string): string => `${NPM_PAGE_PREFIX}${name}`;
