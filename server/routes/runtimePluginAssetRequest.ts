// Reading a request for an installed plugin's file: which plugin, which version, which file, and
// what to serve it as. MulmoClaude's route shape (`/api/plugins/runtime/:pkg/:version/{*splat}`) and
// content types, so a View that loads its own siblings works under either host.

export interface RuntimePluginAssetRequest {
  pkg: string;
  version: string;
  /** Named by a leading `@<sha256>` segment: the page asks for exactly these bytes (#3714). */
  contentKey: string | null;
  subPath: string;
}

// The key sits in the PATH rather than a query so a View's relative imports inherit it: a page keeps
// every module it imported for its lifetime, by URL, and a reinstall can keep the name and version.
const CONTENT_KEY_SEGMENT = /^@([0-9a-f]{64})$/;

const decodeOrNull = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

/** Express 5 hands a multi-segment wildcard as an array, one segment as a string, none as absent. */
function splatSegments(splat: unknown): unknown[] {
  if (Array.isArray(splat)) return splat;
  return typeof splat === "string" ? [splat] : [];
}

export function runtimePluginAssetRequest(params: { pkg?: unknown; version?: unknown; splat?: unknown }): RuntimePluginAssetRequest | null {
  if (typeof params.pkg !== "string" || typeof params.version !== "string") return null;
  const pkg = decodeOrNull(params.pkg);
  const version = decodeOrNull(params.version);
  const segments = splatSegments(params.splat);
  if (pkg === null || version === null || !segments.every((segment): segment is string => typeof segment === "string")) return null;
  const parts = segments.join("/").split("/");
  const keyed = CONTENT_KEY_SEGMENT.exec(parts[0] ?? "");
  const subPath = (keyed === null ? parts : parts.slice(1)).join("/");
  return subPath === "" ? null : { pkg, version, contentKey: keyed?.[1] ?? null, subPath };
}

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".cjs", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

export const runtimePluginAssetContentType = (extension: string): string => CONTENT_TYPES.get(extension.toLowerCase()) ?? "application/octet-stream";
