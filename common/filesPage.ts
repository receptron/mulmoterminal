// The Files pane's rendered-page route (#2269): an HTML file shown in the pane's Preview, addressed
// by PATH rather than by query so that what the page links relatively (an image beside it) resolves
// to a file beside it. Both ends build or read this shape, so it lives here once.
//
//   /api/files/page/<cwd, one encoded segment>/<path, each segment encoded>
//
// The base is ONE segment — `encodeURIComponent` turns its slashes into `%2F` — so a relative URL
// the page resolves stays under the same base, and the path after it is the page's own directory.

export const FILES_PAGE_ROUTE = "/api/files/page";

/** A name the page route serves as a page — and so a name the pane previews as one. One pattern
 *  for both ends, so the pane never offers a Preview the route would answer with a redirect. */
export const HTML_FILE_NAME = /\.html?$/i;

/** The URL of `pathRel` (relative to `cwd`) as a rendered page. */
export const filesPageUrl = (cwd: string, pathRel: string): string =>
  `${FILES_PAGE_ROUTE}/${encodeURIComponent(cwd)}/${pathRel.split("/").map(encodeURIComponent).join("/")}`;

const decoded = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

/** The base and the relative path a page request names, or null when it names none. `tail` is what
 *  follows the route, still percent-encoded. Each path segment is decoded ON ITS OWN and refused if
 *  it then holds a separator: decoding the whole first would let `%2F` smuggle a `/` past the split,
 *  and `..` is left for the caller's containment check, which is where escapes are decided. */
export function filesPageRequest(tail: string): { cwd: string; pathRel: string } | null {
  const [base, ...rest] = tail.split("/");
  const cwd = base === undefined ? null : decoded(base);
  const segments = rest.map(decoded);
  if (!cwd || segments.length === 0) return null;
  if (segments.some((segment) => segment === null || segment === "" || /[/\\]/.test(segment))) return null;
  return { cwd, pathRel: segments.join("/") };
}

// An absolute base, POSIX or Windows. Not `~/`: only some routes expand it, and a relative base each
// route resolves against a directory of its own, so either could name two different folders.
const ABSOLUTE_BASE = /^(?:\/|[A-Za-z]:[\\/])/;
const UNADDRESSABLE_SEGMENT = (segment: string): boolean => segment === "" || segment === "." || segment === ".." || segment.includes("\\");

/** Whether `pathRel` under `cwd` names one file to every route that serves it: an absolute base, and
 *  no `.` or `..` segment (which a browser folds away before asking), empty segment or backslash. */
export const namesOneFile = (cwd: string, pathRel: string): boolean => ABSOLUTE_BASE.test(cwd) && !pathRel.split("/").some(UNADDRESSABLE_SEGMENT);

/** `filesPageUrl` for a page every reader of it resolves to one file, or null: `namesOneFile`, which
 *  also keeps the browser from rewriting the URL, and a URL the route parses back to the same names.
 *  Anything else would leave the URL naming a file other than the one it was built for (#4033). */
export function stablePageUrl(cwd: string, pathRel: string): string | null {
  if (!namesOneFile(cwd, pathRel)) return null;
  const url = filesPageUrl(cwd, pathRel);
  const request = filesPageRequest(url.slice(FILES_PAGE_ROUTE.length + 1));
  return request?.cwd === cwd && request.pathRel === pathRel ? url : null;
}
