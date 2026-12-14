// GET /api/files/page/<cwd>/<path> — an HTML file rendered in the Files pane's Preview (#2269).
//
// Two rules, each borrowed rather than invented, because this route serves file bytes:
//   - WHERE: the base is authorised exactly as the raw route's is (the workspace root or a live
//     session's directory), and the path is contained in it with the same gate. So this reaches
//     nothing /api/files/raw does not — it only changes how an HTML file is served.
//   - HOW: an HTML file goes out under the presentHtml preview CSP (`sendHtmlDocument`), which
//     gives the page an opaque origin and no network. Anything else under the page's directory —
//     the image it links relatively — is handed to the raw route, which already serves it with the
//     right type, the sandbox and Range support; one implementation of that, not two.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Express, Request, Response } from "express";
import { FILES_PAGE_ROUTE, HTML_FILE_NAME, filesPageRequest, stablePageUrl } from "../../../common/filesPage.js";
import { isSameIdentity, type FileIdentity } from "../../files/fileIdentity.js";
import { openVerifiedForRead } from "../../files/verifiedRead.js";
import { authorizedServingBase, resolveContained } from "../../files/pathContainment.js";
import { sendHtmlDocument } from "../plugins/html.js";

/** The raw route's URL for the same file, for a request that is not the page itself. */
const rawUrl = (cwd: string, pathRel: string): string => `/api/files/raw?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(pathRel)}`;

/** The page itself, once its base is authorised: contained, then sent under the preview CSP. */
function sendContainedPage(res: Response, base: string, pathRel: string): void {
  const abs = resolveContained(base, pathRel, os.homedir());
  if (abs) sendHtmlDocument(res, abs, () => resolveContained(base, pathRel, os.homedir()));
  else res.status(403).json({ error: "path escapes the serving root" });
}

export interface FilesPageDeps {
  workspace: string;
  sessionCwds: () => Iterable<string>;
}

/** This route's URL for `pathRel` under `cwd`, or null unless the route would serve exactly the file
 *  whose identity is `refused`: a URL every reader resolves alike, an authorised base, a contained
 *  path, and a regular file that opens for reading as that same file. Asked by the text route when it
 *  refuses a page as too large to edit (#4033), with the identity from its own stat; the two routes
 *  resolve their bases by rules of their own, and must not name two files. */
export function servedPageUrl(deps: FilesPageDeps, cwd: string | null, pathRel: string, refused: FileIdentity): string | null {
  if (cwd === null || !HTML_FILE_NAME.test(pathRel)) return null;
  const url = stablePageUrl(cwd, pathRel);
  const base = url === null ? null : authorizedServingBase(cwd, path.resolve(deps.workspace), deps.sessionCwds());
  if (base === null) return null;
  const contained = () => resolveContained(base, pathRel, os.homedir());
  const served = contained();
  return served !== null && opensAs(served, contained, refused) ? url : null;
}

/** Whether `served` opens, without blocking and through the containment check, as a regular file
 *  with this identity. Nothing is read from it. */
function opensAs(served: string, recheck: () => string | null, refused: FileIdentity): boolean {
  try {
    const fd = openVerifiedForRead(served, recheck);
    if (fd === null) return false;
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      return opened.isFile() && isSameIdentity(opened, refused);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export function mountFilesPageRoute(app: Express, deps: FilesPageDeps): void {
  const root = path.resolve(deps.workspace);
  app.get(new RegExp(`^${FILES_PAGE_ROUTE}/(.+)`), (req: Request, res: Response) => {
    // The still-encoded tail: `req.params` is decoded, and decoding before the split is the smuggle.
    // `req.path` is undecoded too, carries no query, and is relative to wherever the app is mounted.
    const tail = req.path.slice(FILES_PAGE_ROUTE.length + 1);
    const request = filesPageRequest(tail);
    const base = request ? authorizedServingBase(request.cwd, root, deps.sessionCwds()) : null;
    if (!request) {
      res.status(404).json({ error: "not found" });
    } else if (base === null) {
      res.status(403).json({ error: "cwd is not an active session directory" });
    } else if (!HTML_FILE_NAME.test(request.pathRel)) {
      res.redirect(302, rawUrl(request.cwd, request.pathRel));
    } else {
      sendContainedPage(res, base, request.pathRel);
    }
  });
}
