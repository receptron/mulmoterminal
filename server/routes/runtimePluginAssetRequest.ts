// Reading a request for an installed plugin's file: which plugin, which version, which file, and
// what to serve it as. MulmoClaude's route shape (`/api/plugins/runtime/:pkg/:version/{*splat}`) and
// content types, so a View that loads its own siblings works under either host.

export interface RuntimePluginAssetRequest {
  pkg: string;
  version: string;
  subPath: string;
}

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
  const subPath = segments.join("/");
  return subPath === "" ? null : { pkg, version, subPath };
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
