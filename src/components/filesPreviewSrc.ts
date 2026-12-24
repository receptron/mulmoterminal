// WHICH REVISION the Files pane's Markdown preview asks for, with none of the pane in it.
//
// Preview is an iframe onto a route that renders the file ON DISK, so the URL is the whole of
// what it shows — and the URL carried no revision, which is why a file rewritten under it left
// the browser serving the rendering it already had (#2136).
//
// WHICH VIEW is up is a different question and lives in `filesPreviewMode.ts` (#2137).
import { browseQuery } from "./filesPaneApi";
import { MD_PREVIEW_EMBED_ON, MD_PREVIEW_EMBED_PARAM, MD_PREVIEW_TOKEN_PARAM } from "../../common/mdPreviewMessage";
import type { PreviewTheme } from "../../common/previewTheme";
import { filesPageUrl, namesOneFile, stablePageUrl } from "../../common/filesPage";
import type { FilePreviewKind } from "./filePreviewKind";
import { bytesPath } from "./remoteCell";
import { isOutsidePath } from "./filesOutsidePath";

/** The version of the open file ON DISK, as the pane currently knows it.
 *
 *  Preview follows disk even while the buffer is dirty: it is the server's rendering of the
 *  file, so it already showed something other than the buffer before the first keystroke. A
 *  conflict holds the version the poll found on disk; `baseVersion` holds it whenever the
 *  buffer was clean enough to adopt the new content. */
export function diskVersion(baseVersion: string | null, conflict: { version: string | null } | null): string | null {
  return conflict ? conflict.version : baseVersion;
}

/** The `?cwd=&path=&v=&embed=1` the preview iframe asks for.
 *
 *  `/api/files/browse/md` resolves `cwd` and `path` and reads only one thing more, so `v` reaches
 *  no server logic. It is there so the src CHANGES when the file does — the only thing that makes
 *  a browser refetch a document it already has.
 *
 *  `embed` is the one the server does read (#2157): it asks for the same rendering with the
 *  scroll reporter in it, under a policy that lets that one script run and still nothing from the
 *  file. The new tab a clicked `.md` opens builds its own URL without it, and gets the document
 *  with the toolbar that switches to the source and copies (#3238); the pane has those already. */
export function previewQuery(
  cwd: string | null,
  pathRel: string,
  version: string | null,
  theme: PreviewTheme | null = null,
  token: string | null = null,
): string {
  const params = new URLSearchParams(browseQuery(cwd, pathRel));
  if (version) params.set("v", version);
  params.set(MD_PREVIEW_EMBED_PARAM, MD_PREVIEW_EMBED_ON);
  // The document stamps what it says with this, and the host hears nothing without it (#2515).
  if (token) params.set(MD_PREVIEW_TOKEN_PARAM, token);
  // The app's theme (#2263). Part of the URL for the same reason `v` is: a theme change then changes
  // the src, and the frame fetches the document again in the new colours.
  if (theme) Object.entries(theme).forEach(([param, colour]) => params.set(param, colour));
  return params.toString();
}

/** What the Preview frame loads for each kind (#2269), with the disk version in it for `v`'s reason
 *  above. Markdown is rendered by the server; an HTML file is the page itself, by PATH so what it
 *  links relatively resolves beside it (common/filesPage.ts); an SVG is the raw image. With no
 *  root to name, an HTML page has no URL — its route serves only under an authorised base. */
export function previewSrcFor(
  kind: FilePreviewKind,
  cwd: string | null,
  pathRel: string,
  version: string | null,
  theme: PreviewTheme | null,
  token: string | null = null,
): string {
  if (kind === "markdown") return `/api/files/browse/md?${previewQuery(cwd, pathRel, version, theme, token)}`;
  if (kind === "svg") return rawFileSrc(cwd, pathRel, version);
  if (kind === "table") return `/api/files/browse/table?${renderedQuery(cwd, pathRel, version, theme)}`;
  if (kind === "json") return `/api/files/browse/json?${renderedQuery(cwd, pathRel, version, theme)}`;
  if (kind === "gatecrasher") return `/api/files/browse/gatecrasher?${renderedQuery(cwd, pathRel, version, theme)}`;
  // The page route refuses a segment holding `\`, which only a POSIX name can (#4092): no Preview.
  if (!cwd || pathRel.includes("\\")) return "";
  const page = filesPageUrl(cwd, pathRel);
  return version ? `${page}?v=${encodeURIComponent(version)}` : page;
}

/** The route that renders each kind for a tab of its own — the document with the toolbar that
 *  switches to the source and copies (#3238). An HTML page and an SVG have no such document: their
 *  tab is the file itself, from the same route their Preview uses. */
const TAB_ROUTE_BY_KIND: Partial<Record<FilePreviewKind, string>> = {
  markdown: "/api/files/browse/md",
  table: "/api/files/browse/table",
  json: "/api/files/browse/json",
  gatecrasher: "/api/files/browse/gatecrasher",
};

/** The open file's Preview as a tab of its own, or null when it has none — or when the pane has no
 *  root: the routes would fall back to the server's default directory for a URL without `cwd`, and
 *  a tab the pane opens must name the pane's own root. Only `cwd`, `path` and, for a file outside the
 *  root, `within` ride on it: not `embed`,
 *  which asks for the toolbar-less document the iframe wants; not `v` or the theme, which exist to
 *  make the frame refetch; and never the token, which must not leave the frame's own URL. */
export function previewTabUrl(kind: FilePreviewKind, cwd: string | null, pathRel: string): string | null {
  if (!cwd) return null;
  // A top-level tab is the file itself, so it must name exactly the file the Preview drew.
  if (kind === "html") return stablePageUrl(cwd, pathRel);
  if (kind === "svg") return namesOneFile(cwd, pathRel) ? rawFileSrc(cwd, pathRel) : null;
  const route = TAB_ROUTE_BY_KIND[kind];
  if (!route) return null;
  return `${route}?${browseQuery(cwd, pathRel)}`;
}

/** The same tab for a file on a remote host, through the byte proxy (#4211). None for what the proxy has no route
 *  for: an HTML page, and a file outside the root. */
export function remotePreviewTabUrl(host: string, kind: FilePreviewKind, cwd: string | null, pathRel: string): string | null {
  if (kind === "html" || isOutsidePath(pathRel)) return null;
  const url = previewTabUrl(kind, cwd, pathRel);
  return url === null ? null : bytesPath(host, url);
}

/** The table and JSON routes' query: `v` and the theme for `previewQuery`'s reasons, and `embed`
 *  for one of them — it says this is the pane asking, so the document comes without the tab's
 *  toolbar (#3238). Neither document carries a script to report with, so the wire's token stays
 *  off these. */
function renderedQuery(cwd: string | null, pathRel: string, version: string | null, theme: PreviewTheme | null): string {
  const params = new URLSearchParams(browseQuery(cwd, pathRel));
  if (version) params.set("v", version);
  params.set(MD_PREVIEW_EMBED_PARAM, MD_PREVIEW_EMBED_ON);
  if (theme) Object.entries(theme).forEach(([param, colour]) => params.set(param, colour));
  return params.toString();
}

/** The raw route's URL for the file — an SVG's Preview, and the picture a raster image shows as;
 *  through the byte proxy for a file on a remote host (#3506). */
export function rawFileSrc(cwd: string | null, pathRel: string, version: string | null = null, host: string | null = null): string {
  const params = new URLSearchParams(browseQuery(cwd, pathRel));
  if (version) params.set("v", version);
  return bytesPath(host, `/api/files/raw?${params.toString()}`);
}
