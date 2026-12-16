// Project-scoped file browsing + editing for the full-screen Files view. Takes a
// `?cwd=` project dir (the directory a terminal's session runs in) so each terminal
// browses/edits ITS OWN project. list/text/md are read-only GETs; write is a PUT.
//
// Security: the same loopback/trusted-local-user posture as the worktree/session
// endpoints — any absolute existing dir is an allowed base — but `path` is always
// contained within that base (no `..`/absolute escape), for reads AND writes. Rendered
// markdown is served under a sandbox CSP so embedded scripts can't run in the app origin.
import path from "node:path";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { Marked, type Token, type Tokens } from "marked";
import type { Express, Request, Response } from "express";
import type { FileIdentity } from "./fileIdentity.js";
import { statRevision } from "./statRevision.js";
import os from "node:os";
import { hasErrnoCode } from "../errors.js";
import { backupHolds, listBackups, readBackup, storeBackup } from "./backup-store.js";
import { writeVerified, type Recheck } from "./verifiedWrite.js";
import { readVerified } from "./verifiedRead.js";
import { losslessText } from "./editableText.js";
import { containedPath, expandTilde, namedBase, resolveBase, resolveContained, symlinkEscapeOf } from "./pathContainment.js";
import { SYMLINK_ESCAPE, SYMLINK_ESCAPE_FIELD, SYMLINK_ESCAPE_PATH_FIELD } from "../../common/symlinkEscape.js";
import { AMBIGUOUS_FIELD, AMBIGUOUS_STATUS, ROOT_PARAM } from "../../common/ambiguousSpelling.js";
import { isRecord } from "../../common/isRecord.js";
import { ambiguousRootEntry, type EntryKind } from "./ambiguousSpelling.js";
import { servedImageSrc, type ServedDoc } from "./mdImageSrc.js";
import { listProjectFiles } from "./project-files.js";
import { browseEntryOf, type BrowseEntry } from "./browseEntry.js";
import { answered, modeFromProbe, parseSearchOutput, searchArgv, SEARCH_TIMEOUT_MS } from "./file-search.js";
import { CONTEXT_RADIUS_LINES, isSearchable, lineWindow, type SearchRequest, type SearchResult } from "../../common/fileSearch.js";
import { git } from "../git/worktrees.js";
import { htmlDoc, jsonHtmlParts, tableHtmlParts, themeStyle, type RenderedParts } from "./renderedDoc.js";
import { gatecrasherPolicyBody } from "./gatecrasherSiblings.js";
import { renderedTabDoc, tabToolLabelsFor, TAB_TOOL_LANGUAGES, type RenderedKind } from "./renderedTabTools.js";
import { delimiterForExtension } from "../../common/delimited.js";
import { fenceColourer } from "./codeHighlight.js";
import { numberedCodeRenderer } from "./previewCodeFence.js";
import { previewCodeBlocks } from "../../common/previewCodeBlocks.js";
import { previewThemeFromQuery, type PreviewTheme } from "../../common/previewTheme.js";
import { mdPreviewEmbedCsp, newPreviewNonce, wantsMdPreviewEmbed } from "./mdPreviewEmbed.js";
import { mdPreviewReporterTag } from "./mdPreviewReporter.js";
import { diagramFenceRenderer, MERMAID_STYLE, mermaidBootstrapTag, mermaidThemeFor } from "./previewMermaid.js";
import { installedMermaid, mountMermaidAssetRoute } from "./mermaidAssets.js";
import { isPreviewToken, MD_PREVIEW_EMBED_PARAM, MD_PREVIEW_TOKEN_PARAM } from "../../common/mdPreviewMessage.js";
import { requestBody } from "../routes/requestBody.js";
import { mountFilesTreeRoutes } from "./files-tree-routes.js";
import { splitFrontmatter } from "@mulmoclaude/markdown-utils/markdown/frontmatter";
import { MATH_STYLE, previewMath } from "./previewMath.js";
import { mountFilesGitStatusRoute } from "./files-git-status.js";
import { dirConfigDetail, dirConfigDirOf } from "../config/dir/dir-config.js";
import { dirConfigSaveReport, type DirConfigSaveReport } from "../../common/dirConfigSaveReport.js";

// Cap on the bytes served to the editor / accepted on write — a text editor, not a
// blob store. Large/binary files are refused rather than streamed into a textarea.
export const MAX_EDIT_BYTES = 2 * 1024 * 1024;

/** Wrap marked's HTML output in the shared self-contained document (served sandboxed). */
export const mdToHtmlDoc = (bodyHtml: string, title: string): string => htmlDoc(bodyHtml, title);

// A file's version token, handed to the editor with its text and handed back on save so a
// write that would clobber someone else's is refused instead (the agent running in that very
// directory is the someone else). Content, not mtime: a one-second-resolution filesystem or
// two writes inside a clock tick report "unchanged" for exactly the race this guards.
// Computed from raw bytes and never by the client, so a BOM or invalid UTF-8 can't make the
// two sides disagree about what the file is.
const versionOfBytes = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex").slice(0, 16);

export type OnDisk = { kind: "file"; bytes: Buffer } | { kind: "missing" } | { kind: "escaped" };

/** What is at `abs` now, read only once the open file is the one `recheck` names (#3306). ONLY a
 *  missing file reads as "missing": one that exists but can't be read (permissions, a transient I/O
 *  error) must not answer "absent", or a `baseVersion: null` write would sail past the conflict check
 *  and overwrite it. Anything else throws, and the caller fails instead of guessing. */
export function readOnDisk(abs: string, recheck: Recheck): OnDisk {
  try {
    const bytes = readVerified(abs, recheck);
    return bytes === null ? { kind: "escaped" } : { kind: "file", bytes };
  } catch (err) {
    if (hasErrnoCode(err) && err.code === "ENOENT") return { kind: "missing" };
    throw err;
  }
}

/** The version `baseVersion` is compared against: null for a missing file, which is also what a
 *  caller passes to say "I expect to be creating this". */
const versionOf = (onDisk: OnDisk): string | null => (onDisk.kind === "file" ? versionOfBytes(onDisk.bytes) : null);

const ESCAPES_ROOT = { error: "path escapes the project root" };

const followedStat = (abs: string): fs.Stats | null => {
  try {
    return fs.statSync(abs);
  } catch {
    return null;
  }
};

// Directory listing, directories first then files, each alphabetical. Dotfiles are
// kept (a project's config often lives in them) but node_modules/.git are noisy —
// still listed; the UI can collapse them.
export function listEntries(absDir: string): BrowseEntry[] {
  return fs
    .readdirSync(absDir, { withFileTypes: true })
    .map((d) => browseEntryOf(d.name, d.isDirectory(), () => followedStat(path.join(absDir, d.name))))
    .sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1; // directories first
      return a.name.localeCompare(b.name);
    });
}

// Project base + relative path from a browse request's query. browseBase falls back to
// the server's default cwd; browseRel defaults to "" (the base itself).
const browseBase = (req: Request, defaultCwd: string): string =>
  resolveBase(typeof req.query.cwd === "string" ? req.query.cwd : null, defaultCwd, os.homedir());
/** The browse base for a raw `?cwd=` value, for a route mounted outside this file. */
const baseResolver =
  (defaultCwd: string) =>
  (cwd: unknown): string =>
    resolveBase(typeof cwd === "string" ? cwd : null, defaultCwd, os.homedir());
const browseRel = (req: Request): string => (typeof req.query.path === "string" ? req.query.path : "");

const queryText = (value: unknown): string | null => (typeof value === "string" ? value : null);

// ENAMETOOLONG: a folded candidate longer than a name may be cannot be on the disk.
const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR", "ENAMETOOLONG"]);

const isAbsence = (e: unknown): boolean => isRecord(e) && typeof e.code === "string" && ABSENT_CODES.has(e.code);

/** What is at `abs`, following a link. */
function entryKind(abs: string): EntryKind {
  try {
    return fs.statSync(abs).isDirectory() ? "dir" : "file";
  } catch (e) {
    return isAbsence(e) ? linkKind(abs) : "unknown";
  }
}

/** A link that leads nowhere is still an entry by that name. */
function linkKind(abs: string): EntryKind {
  try {
    return fs.lstatSync(abs).isSymbolicLink() ? "file" : null;
  } catch (e) {
    return isAbsence(e) ? null : "unknown";
  }
}

/** The pane's root as the list route resolves it: an absolute one that is no longer a readable
 *  directory is null, never the default, which may not hold the clashing entry. */
function paneRoot(within: string, defaultCwd: string): string | null {
  const absolute = within !== "" && path.isAbsolute(expandTilde(within, os.homedir()));
  return absolute ? namedBase(within, defaultCwd, os.homedir()) : defaultCwd;
}

/** The root entry this request's `~` or drive spelling could also mean (#4078), or null. */
const ambiguousEntryFor = (req: Request, base: string, defaultCwd: string): string | null =>
  ambiguousRootEntry(
    { cwd: queryText(req.query.cwd), path: browseRel(req), within: queryText(req.query[ROOT_PARAM]) },
    { base, rootOf: (within) => paneRoot(within, defaultCwd), kindOf: entryKind, backslashNames: path.sep === "/" },
  );

// Resolve `path` under the request's project base; 403 (and returns null) if it escapes —
// lexically OR through a symlink. One containment gate shared by every route (read + write); the
// entrances below differ in how the BASE is chosen, and the backup ones skip the 422.
/** `path` resolved under `base`, or null after answering: 404 for a base that is gone (a named
 *  directory that is not there any more), 422 for a spelling the pane's root could also mean
 *  (unless `defaultCwd` is null), 403 for a path that escapes it. */
function containedUnder(base: string | null, req: Request, res: Response, defaultCwd: string | null): string | null {
  if (base === null) {
    res.status(404).json({ error: "that directory is not there any more" });
    return null;
  }
  const ambiguous = defaultCwd === null ? null : ambiguousEntryFor(req, base, defaultCwd);
  if (ambiguous !== null) {
    res.status(AMBIGUOUS_STATUS).json({ error: `this path could also mean "${ambiguous}" in the folder being browsed`, [AMBIGUOUS_FIELD]: ambiguous });
    return null;
  }
  const abs = resolveContained(base, browseRel(req), os.homedir());
  if (!abs) {
    const throughSymlink = symlinkEscapeOf(base, browseRel(req), os.homedir());
    const symlinkFields = throughSymlink ? { [SYMLINK_ESCAPE_FIELD]: SYMLINK_ESCAPE, [SYMLINK_ESCAPE_PATH_FIELD]: throughSymlink } : {};
    res.status(403).json({ ...ESCAPES_ROOT, ...symlinkFields });
    return null;
  }
  return abs;
}

/** The base a READ resolves against. An ABSOLUTE `cwd` that is no longer a directory is null, never
 *  the default workspace: a same-named file there would be served under the name of the one that
 *  vanished — the pane polls an outside file's version against its own directory, and would reload
 *  the workspace's file in its place (Codex on #3264). Absent or relative, the default as ever. */
function readBase(req: Request, defaultCwd: string): string | null {
  const named = typeof req.query.cwd === "string" ? req.query.cwd : null;
  const absolute = named !== null && path.isAbsolute(expandTilde(named, os.homedir()));
  return absolute ? namedBase(named, defaultCwd, os.homedir()) : browseBase(req, defaultCwd);
}

const containedFor = (req: Request, res: Response, defaultCwd: string): string | null => containedUnder(readBase(req, defaultCwd), req, res, defaultCwd);

/** `containedFor` for a request that CHANGES a file: a cwd that was named but is no longer a
 *  directory is refused rather than read as the default workspace, where the write would land on a
 *  same-named file in another folder (Codex on #2676). */
const changeBase = (req: Request, defaultCwd: string): string | null =>
  namedBase(typeof req.query.cwd === "string" ? req.query.cwd : null, defaultCwd, os.homedir());

/** `containedFor` for the backup store, which keeps a copy and touches neither file a `~` spelling
 *  could mean: an edit that can no longer be saved must still be banked (#4078). */
const containedForBackup = (req: Request, res: Response, defaultCwd: string): string | null => containedUnder(readBase(req, defaultCwd), req, res, null);
const containedForBackupChange = (req: Request, res: Response, defaultCwd: string): string | null =>
  containedUnder(changeBase(req, defaultCwd), req, res, null);

const containedForChange = (req: Request, res: Response, defaultCwd: string): string | null =>
  containedUnder(changeBase(req, defaultCwd), req, res, defaultCwd);

/** The containment check under `base`, to be asked again once the file is open (#3306). */
const recheckUnder =
  (base: string | null, req: Request): Recheck =>
  () =>
    base === null ? null : resolveContained(base, browseRel(req), os.homedir());

const recheckForRead = (req: Request, defaultCwd: string): Recheck => recheckUnder(readBase(req, defaultCwd), req);
const recheckForChange = (req: Request, defaultCwd: string): Recheck => recheckUnder(changeBase(req, defaultCwd), req);

/** The rendering of a file and its style, for whichever shell the request gets. `theme` is the
 *  app's colours when the Files pane asked for them (#2263), else null: a rendering that has no
 *  use for them ignores it. */
type RenderedBody = (text: string, title: string, doc: ServedDoc, theme: PreviewTheme | null, language: unknown) => RenderedParts | Promise<RenderedParts>;

/** The same document for a host that will embed it, carrying the nonce the one permitted script
 *  has to declare. A route that has no reason to be embedded does not define one. */
type EmbedDoc = (text: string, title: string, nonce: string, doc: ServedDoc, theme: PreviewTheme | null, token: string | null) => string | Promise<string>;

/** Where the served document sits, measured LEXICALLY from the request rather than from the real
 *  path: a browser resolves a relative `src` against where the document appears to be, and a
 *  symlinked document appears where the link is. */
function servedDoc(req: Request, defaultCwd: string): ServedDoc {
  const base = browseBase(req, defaultCwd);
  const lexical = containedPath(base, expandTilde(browseRel(req), os.homedir())) ?? path.resolve(base);
  const dirRel = path.relative(path.resolve(base), path.dirname(lexical)).split(path.sep).join("/");
  return { base, dirRel };
}

// The file's text, or null with the response already answered. Shared by the rendered views
// so "directory / too large / missing" reads the same from every one of them.
function readTextOr4xx(res: Response, abs: string, recheck: Recheck): string | null {
  try {
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      res.status(400).json({ error: "not a file" });
      return null;
    }
    // The same cap as /text and /write: a huge file must not be read and parsed into memory.
    if (stat.size > MAX_EDIT_BYTES) {
      res.status(413).json({ error: "file too large" });
      return null;
    }
    // Same rule as /text: a file whose bytes do not survive UTF-8 is not something to render as
    // a document either, and reading it here with "utf8" would put the same replaced content on
    // screen. Refused at the source so neither surface has to recognise mojibake (#2038).
    const bytes = readVerified(abs, recheck);
    if (bytes === null) {
      res.status(403).json(ESCAPES_ROOT);
      return null;
    }
    const text = losslessText(bytes);
    if (text === null) {
      res.status(415).json({ error: "this file cannot be shown as text", kind: "binary" });
      return null;
    }
    return text;
  } catch {
    res.status(404).json({ error: "not found" });
    return null;
  }
}

// A rendered view (#808): read the file the same guarded way, answer with a self-contained
// document. Only the rendering differs between routes, so that is all the caller supplies — and
// one route serves three documents built on it, told apart by `?embed=1`:
//
//   - `?embed=1` on a route with an `embed` document: the Files pane's Markdown Preview, the same
//     rendering with the scroll reporter in it (#2157), under the nonce'd policy that lets that one
//     script run.
//   - `?embed=1` on a route without one (JSON, a table): still the Files pane, whose Preview has
//     the pane's own toolbar beside it. It gets the bare rendering under the bare `sandbox`, byte
//     for byte what it always got.
//   - no `?embed`: a tab of its own — the one a clicked path in terminal output opens. It gets the
//     toolbar that switches to the file's source and copies either (#3238), and so the same policy
//     as the pane's Markdown: `sandbox allow-scripts` admitting the toolbar's script by nonce and
//     nothing the file contains.
//
// The pane says `embed=1` on every Preview URL (filesPreviewSrc.ts) so that no document it shows
// carries a toolbar it did not ask for.
function mountRenderedRoute(app: Express, routePath: string, defaultCwd: string, kind: RenderedKind, body: RenderedBody, embed?: EmbedDoc): void {
  app.get(routePath, async (req, res) => {
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    const text = readTextOr4xx(res, abs, recheckForRead(req, defaultCwd));
    if (text === null) return;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const title = path.basename(abs);
    const doc = servedDoc(req, defaultCwd);
    const embedding = wantsMdPreviewEmbed(req.query[MD_PREVIEW_EMBED_PARAM]);
    if (embed && embedding) {
      // One nonce per response, never reused and never derived from anything in the file: it is
      // what separates the one script this server wrote from every script the file contains.
      //
      // Which is also why this response must never become one a 304 can answer. Express derives
      // its ETag from the body, and the body carries the nonce — so a conditional request always
      // misses and comes back with a header and a body that agree. Giving this route a
      // `Last-Modified` or a `Cache-Control` would break that: a 304 sends the NEW header over
      // the browser's OLD body, the nonces no longer match, and the script is blocked — which
      // looks exactly like a preview that has quietly stopped remembering.
      const nonce = newPreviewNonce();
      res.setHeader("Content-Security-Policy", mdPreviewEmbedCsp(nonce));
      // The pane's theme, when it sent one (#2263). A value that is not a hex colour drops the
      // whole theme, so the document falls back to the reader's system colours.
      // The host's token for this document (#2515), stamped on everything its reporter says. It rides
      // in this URL, so the URL must not follow the frame anywhere: a page the document navigates its
      // frame to would otherwise read it back from `document.referrer`. Chromium already sends no
      // referrer from this opaque-origin document (measured); the header makes that every browser's.
      res.setHeader("Referrer-Policy", "no-referrer");
      const token = req.query[MD_PREVIEW_TOKEN_PARAM];
      res.send(await embed(text, title, nonce, doc, previewThemeFromQuery(req.query), isPreviewToken(token) ? token : null));
      return;
    }
    const language = req.acceptsLanguages(...TAB_TOOL_LANGUAGES);
    const { html, style } = await body(text, title, doc, previewThemeFromQuery(req.query), language);
    if (embedding) {
      res.setHeader("Content-Security-Policy", "sandbox");
      res.send(htmlDoc(html, title, style));
      return;
    }
    // The tab's nonce is minted and cached-against exactly as the embeddable document's is (above):
    // the body carries it, so no 304 can answer this response with a header that no longer matches.
    const nonce = newPreviewNonce();
    res.setHeader("Content-Security-Policy", mdPreviewEmbedCsp(nonce));
    const labels = tabToolLabelsFor(language, kind);
    res.send(renderedTabDoc({ html, source: text, title, style, nonce, labels }));
  });
}

/** The search a request asks for, or null when it asks for nothing searchable. `regex` and
 *  `case` are opt-in: absent means literal matching and smart case, which is what a query typed
 *  into an empty box should do. */
function searchRequestFrom(req: Request): SearchRequest | null {
  const query = typeof req.query.q === "string" ? req.query.q : "";
  if (!isSearchable(query)) return null;
  // Only the exact string "1" turns a mode on. A checkbox sends a value we choose, and reading
  // anything truthy would make `?regex=false` enable regex.
  const flag = (name: string): boolean => req.query[name] === "1";
  return { query, regex: flag("regex"), ...(flag("case") ? { caseSensitive: true } : {}) };
}

/** Why a search did not happen. Two different things can refuse now, and the reader can only act on
 *  one of them, so they must not share a sentence.
 *
 *  `no-mode` is the probe failing — the machine was too busy to answer whether this is a repository.
 *  Nothing about the request is wrong and retrying is the whole remedy. Blaming the pattern here,
 *  which the previous single message did whenever regex mode was on, sends the reader to edit a
 *  regular expression that is perfectly good. */
type Refusal = "no-mode" | "search-refused";

const refusalMessage = (why: Refusal, request: SearchRequest): string => {
  if (why === "no-mode") return "the search could not be started here — try again";
  // The pattern is named only in regex mode, where it is the one part of the request git can
  // reject: a fixed string cannot be a bad pattern, so blaming it there would be equally wrong.
  return request.regex ? "that regular expression could not be used" : "the search could not be run in this directory";
};

/**
 * One search, in the mode this directory calls for.
 *
 * THE MODE IS ASKED, NOT INFERRED FROM A FAILURE — and that inversion is the whole of this
 * function. Inferring it drew three separate findings in one review: an invalid regex read as "not
 * a repository", a timed-out repository search answered as a successful `no-index` result, and a
 * plain directory refused because its first probe lost a race under load. Every patch was right
 * about the case it named and wrong about the shape, because `git grep` has ONE exit code (128) for
 * every refusal it makes and the stderr that separates them is discarded by design. No reading of
 * that code can carry the distinction, so the code is no longer asked to.
 *
 * What is PERMITTED is now the rule: a result comes back only when git ANSWERED — exit 0 or 1 — in
 * a mode chosen before the search ran. Everything else is a refusal, whatever caused it.
 *
 * TWO subprocesses either way, and that is a deliberate trade. Asking costs one more in a
 * repository than inferring did; it saves one in a plain directory, where the repository attempt
 * was always going to fail. Uniform beats cheaper-on-average here: the old shape's cost depended on
 * which answer came back, which is exactly what made its failures load-sensitive.
 */
async function runSearch(root: string, request: SearchRequest, signal: AbortSignal): Promise<SearchResult | Refusal> {
  const mode = modeFromProbe(await git(["rev-parse", "--is-inside-work-tree"], root, SEARCH_TIMEOUT_MS, signal));
  // A probe that did not ANSWER is not a mode. Defaulting here — which the first version of this
  // inversion did — sends a repository whose probe merely timed out into plain-directory mode, and
  // the search comes back with `.gitignore` unapplied.
  if (!mode) return "no-mode";
  const result = await git(searchArgv(request, mode), root, SEARCH_TIMEOUT_MS, signal);
  // A refusal is a refusal. There is no second mode to fall back to, because the first one was not
  // a guess — so whatever went wrong belongs to the search, and saying "nothing matched" about it
  // would be the misleading answer this shape exists to stop telling.
  return answered(result.code) ? { ...parseSearchOutput(result.stdout, result.code === null), source: mode } : "search-refused";
}

/** A refusal is one of two strings; a result is an object. */
const isRefusal = (outcome: SearchResult | Refusal): outcome is Refusal => typeof outcome === "string";

/** The content-search route. Its own mount for the reason `mountWriteRoute` is: the browse routes
 *  are already at the line budget, and a route that shells out deserves to be read on its own. */
function mountSearchRoute(app: Express, defaultCwd: string): void {
  // Search the CONTENTS of every file under the project base (#2140) — the companion to
  // /browse/index, which searches their names. Rooted at the base and not at `?path=` for the same
  // reason the index is: a result is handed to the tree and the editor, both of which resolve
  // relative to the root.
  //
  // Server-side per query, where the name finder ships its whole list once: the browser can hold
  // every path and cannot hold every file's text. So this is one subprocess per keystroke-after-
  // debounce, and the client aborts the previous one.
  app.get("/api/files/browse/search", async (req, res) => {
    const root = browseBase(req, defaultCwd);
    const request = searchRequestFrom(req);
    if (!request) return res.status(400).json({ error: "a search needs a query" });
    // A search the browser has walked away from is a subprocess nobody is waiting for. The panel
    // aborts its fetch on every keystroke-after-debounce, so without this each abandoned query
    // still costs a full `git grep` on a large repository — the client's cancellation would be a
    // claim about itself rather than about the work.
    //
    // Guarded on `writableEnded` because `close` also fires after a NORMAL response, where aborting
    // would kill nothing and mislead the next reader. Measured: a completed GET emits close with
    // `writableEnded === true`; a client abort before the response emits it with `false`.
    const hungUp = new AbortController();
    req.on("close", () => {
      if (!res.writableEnded) hungUp.abort();
    });
    try {
      const outcome = await runSearch(root, request, hungUp.signal);
      if (isRefusal(outcome)) return res.status(422).json({ error: refusalMessage(outcome, request) });
      res.json(outcome);
    } catch (err) {
      console.error("[api] /api/files/browse/search failed:", err);
      res.status(500).json({ error: "search failed" });
    }
  });
}

/** A whole number of at least `min` off the query string, or null for anything that is not one.
 *
 *  Digits only, so `"1e3"`, `"1.5"` and a leading `+` are all refused rather than coerced into a
 *  number that was never asked for — and `Number.isSafeInteger` catches the run of digits too long to
 *  survive being a number at all. */
const wholeNumberParam = (value: unknown, min: number): number | null => {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const whole = Number(value);
  return Number.isSafeInteger(whole) && whole >= min ? whole : null;
};

const FIRST_LINE = 1;
const FIRST_BLOCK = 0;

/** The lines around one line of a file, for the search panel's peek at a result (#2159).
 *
 *  Its OWN route rather than `/text`, which looks like it would do: `/text` calls `storeBackup`,
 *  because opening a file for editing is the last moment its content is certainly intact. Merely
 *  looking at five lines of a result is not that moment, and reusing it would rotate a backup every
 *  time the reader pressed an arrow key.
 *
 *  It does share `/text`'s guards through `readTextOr4xx`, so "directory / too large / not text /
 *  missing" is refused here exactly as it is everywhere else in this file. */
function mountLinesRoute(app: Express, defaultCwd: string): void {
  app.get("/api/files/browse/lines", (req, res) => {
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    const around = wholeNumberParam(req.query.line, FIRST_LINE);
    if (around === null) return res.status(400).json({ error: "line must be a positive integer" });
    const text = readTextOr4xx(res, abs, recheckForRead(req, defaultCwd));
    if (text === null) return;
    res.json(lineWindow(text, around, CONTEXT_RADIUS_LINES));
  });
}

/** The `index`-th code block as the Preview draws it, for its copy button (#2615). Read-only like
 *  `/lines` and for the same reason: pressing a button is not opening the file, so no backup rotates. */
function mountCodeBlockRoute(app: Express, defaultCwd: string): void {
  app.get("/api/files/browse/code-block", (req, res) => {
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    const index = wholeNumberParam(req.query.index, FIRST_BLOCK);
    if (index === null) return res.status(400).json({ error: "index must be a whole number" });
    const text = readTextOr4xx(res, abs, recheckForRead(req, defaultCwd));
    if (text === null) return;
    const block = previewCodeBlocks(text)[index];
    return block ? res.json(block) : res.status(404).json({ error: "no such code block", kind: "no-block" });
  });
}

// marked's union carries a generic token whose fields are `any`, so `type === "image"` alone
// does not narrow it.
const isImageToken = (token: Token): token is Tokens.Image => token.type === "image";

interface MdRender {
  html: string;
  /** How many mermaid fences were drawn with a placeholder — none in the plain document. */
  diagrams: number;
  /** The maths style the document needs, or "" when it has no maths renderer (#3017). */
  style: string;
}

/** Markdown to HTML with each relative image pointed at the raw route, beside the document
 *  rather than under `/api/files/browse/` (#2261). A fresh instance per document, because the
 *  rewrite depends on where THIS document sits. Front matter is metadata, not body (#2264): only a
 *  block that parses as YAML counts, as on the Canvas and in MulmoClaude — a document may open
 *  with a `---` rule, and that is body. A mermaid fence gets its placeholder only in the document
 *  that will run the script drawing it (#2991). */
const mdRender = async (text: string, doc: ServedDoc, withDiagrams: boolean): Promise<MdRender> => {
  const numbered = numberedCodeRenderer(fenceColourer());
  const fences = diagramFenceRenderer(numbered);
  const { body } = splitFrontmatter(text);
  const math = await previewMath(body);
  const marked = new Marked({
    walkTokens(token) {
      if (!isImageToken(token)) return;
      token.href = servedImageSrc(token.href, doc) ?? token.href;
    },
    // A fence in a language with a grammar is coloured here (#2579); every block is numbered for the
    // Preview's copy button (#2615).
    renderer: { code: withDiagrams ? fences.code : numbered },
  });
  // Maths is typeset in BOTH documents: it is SVG, so the plain one needs no script to show it.
  if (math) marked.use(math);
  const html = await marked.parse(body);
  return { html, diagrams: fences.drawn(), style: math ? MATH_STYLE : "" };
};

/** The Markdown rendering without diagrams, for the documents that run no module script. */
const mdBody: RenderedBody = async (text, _title, doc) => {
  const { html, style } = await mdRender(text, doc, false);
  return { html, style };
};

/** The same document with the scroll reporter as its last body element (#2157) — followed by the
 *  script drawing the diagrams, for a document that has any (#2991). Composed here rather than
 *  inside `htmlDoc` so the shared document shell stays a shell that never runs anything, whoever
 *  calls it. */
const embedMdWith =
  (mermaidEntryUrl: string): EmbedDoc =>
  async (text, title, nonce, doc, theme, token) => {
    const { html, diagrams, style: mathStyle } = await mdRender(text, doc, true);
    const diagramsScript = diagrams ? mermaidBootstrapTag(nonce, mermaidEntryUrl, mermaidThemeFor(theme)) : "";
    const style = (theme ? themeStyle(theme) : "") + (diagrams ? MERMAID_STYLE : "") + mathStyle;
    return htmlDoc(html + mdPreviewReporterTag(nonce, token) + diagramsScript, title, style);
  };

/** The rendered views (#808): Markdown, indented JSON, a delimited file as a table, and a gatecrasher policy (#3933). */
function mountRenderedRoutes(app: Express, defaultCwd: string): void {
  const serveRendered = (routePath: string, kind: RenderedKind, body: RenderedBody, embed?: EmbedDoc) =>
    mountRenderedRoute(app, routePath, defaultCwd, kind, body, embed);
  serveRendered("/api/files/browse/md", "markdown", mdBody, embedMdWith(mountMermaidAssetRoute(app, installedMermaid())));
  serveRendered("/api/files/browse/json", "json", (text, _title, _doc, theme) => jsonHtmlParts(text, theme));
  // The delimiter comes from the file's own extension, so one route serves .csv and .tsv.
  serveRendered("/api/files/browse/table", "table", (text, title, _doc, theme) =>
    tableHtmlParts(text, title, delimiterForExtension(path.extname(title)), theme),
  );
  serveRendered("/api/files/browse/gatecrasher", "gatecrasher", gatecrasherPolicyBody(MAX_EDIT_BYTES));
}

function mountListRoute(app: Express, defaultCwd: string): void {
  app.get("/api/files/browse/list", (req, res) => {
    const root = browseBase(req, defaultCwd);
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    try {
      if (!fs.statSync(abs).isDirectory()) return res.status(400).json({ error: "not a directory" });
      // Node cannot list a folder through a descriptor, so the check is asked again once it has been
      // read: a listing taken through a folder swapped for a link out, still in place, is refused
      // rather than answered (#3306). A swap undone before then is not seen.
      const entries = listEntries(abs);
      if (recheckForRead(req, defaultCwd)() === null) return res.status(403).json(ESCAPES_ROOT);
      res.json({ cwd: path.resolve(root), path: browseRel(req), entries });
    } catch {
      res.status(404).json({ error: "not found" });
    }
  });
}

export function mountFilesBrowseRoutes(app: Express, deps: BrowseDeps): void {
  const { defaultCwd, backupRoot } = deps;

  mountSearchRoute(app, defaultCwd);
  mountLinesRoute(app, defaultCwd);
  mountCodeBlockRoute(app, defaultCwd);
  mountFilesGitStatusRoute(app, { base: baseResolver(defaultCwd), maxHeadBytes: MAX_EDIT_BYTES });

  mountListRoute(app, defaultCwd);

  // Every file in the project as one flat list, for the pane's "open by name" finder (#2099).
  // Rooted at the project base and NOT at `?path=`: the finder hands what it picks straight to
  // the tree and the editor, both of which resolve relative to the root, so a list relative to
  // some subdirectory would open the wrong file at every depth.
  app.get("/api/files/browse/index", async (req, res) => {
    const root = browseBase(req, defaultCwd);
    try {
      res.json(await listProjectFiles(root));
    } catch {
      res.status(404).json({ error: "not found" });
    }
  });

  app.get("/api/files/browse/text", (req, res) => {
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    try {
      // bigint, so the identity handed on below is a Windows file id without its low bits lost.
      const stat = fs.statSync(abs, { bigint: true });
      if (stat.isDirectory()) return res.status(400).json({ error: "not a file" });
      if (stat.size > BigInt(MAX_EDIT_BYTES)) return res.status(413).json({ ...tooLargeToEdit(req, stat, deps.pageUrl), revision: statRevision(stat) });
      // One read for both, so the version can't describe a different revision than the text.
      const bytes = readVerified(abs, recheckForRead(req, defaultCwd));
      if (bytes === null) return res.status(403).json(ESCAPES_ROOT);
      // Refused rather than streamed into a textarea, which is what MAX_EDIT_BYTES' own comment
      // always claimed and only the size half of ever did. `toString("utf8")` replaces every byte
      // it cannot represent, so the file is already destroyed by the time it reaches the editor —
      // typing one character then commits the whole replacement (#2038: a 324-byte xlsx came back
      // 336 bytes and no longer opened as a zip). The BACKUP is taken from this same string, so
      // the safety net was storing the damaged version too; both are skipped by returning here.
      const text = losslessText(bytes);
      // The version lets the pane tell a rewrite from the next tick of the same bytes.
      if (text === null) return res.status(415).json({ error: "this file cannot be edited as text", kind: "binary", version: versionOfBytes(bytes) });
      // Opening is the last moment this content is certainly intact — the editor may save over
      // it, and the agent in this directory may too. Same-content re-opens don't rotate.
      storeBackup(abs, text, backupRoot);
      res.json({ text, version: versionOfBytes(bytes) });
    } catch {
      res.status(404).json({ error: "not found" });
    }
  });

  // Just the version, for the editor's periodic "did this move under me?" check. The full
  // /text response would ship the whole file every poll to answer a 16-character question.
  app.get("/api/files/browse/version", (req, res) => {
    const abs = containedFor(req, res, defaultCwd);
    if (!abs) return;
    try {
      // The same cap as /text and /write. Without it, a file replaced on disk by a huge one
      // would be read and hashed in full on every poll — for a file the editor could no longer
      // open or save anyway.
      // Over it, the file's stat stands in for the hash, so a rewritten preview still shows as one.
      const stat = fs.statSync(abs, { bigint: true, throwIfNoEntry: false });
      if (stat && stat.size > BigInt(MAX_EDIT_BYTES)) return res.status(413).json({ error: "file too large", revision: statRevision(stat) });
      const onDisk = readOnDisk(abs, recheckForRead(req, defaultCwd));
      if (onDisk.kind === "escaped") return res.status(403).json(ESCAPES_ROOT);
      res.json({ version: versionOf(onDisk) });
    } catch {
      res.status(500).json({ error: "failed to read file" });
    }
  });

  mountRenderedRoutes(app, defaultCwd);
  mountWriteRoute(app, deps);
  mountFilesTreeRoutes(app, { base: (cwd) => namedBase(typeof cwd === "string" ? cwd : null, defaultCwd, os.homedir()) });
  mountBackupRoute(app, deps);
}

type BrowseDeps = {
  defaultCwd: string;
  backupRoot: string;
  /** The page route's URL for this file, when it would serve exactly it: a page too large to edit
   *  still has its Preview. */
  pageUrl?: (cwd: string | null, pathRel: string, refused: FileIdentity) => string | null;
  /** Told when a save wrote a directory's `.mulmoterminal.json` / `.local.json`, so every open
   *  view re-reads that directory's config — the same signal an agent's write already sends. */
  onDirConfigWritten?: (dir: string) => void;
};

/** The text route's 413. `pageUrl` is where the page route draws this same file, so the pane can show
 *  its Preview without the editor (#4033); absent, the pane offers Open in OS as for any other file. */
function tooLargeToEdit(req: Request, refused: FileIdentity, pageUrl: BrowseDeps["pageUrl"]): { error: string; pageUrl?: string } {
  const [cwd, pathRel] = [req.query.cwd, req.query.path];
  const root = typeof cwd === "string" ? cwd : null;
  const url = typeof pathRel === "string" ? (pageUrl?.(root, pathRel, refused) ?? null) : null;
  return { error: "file too large to edit", ...(url === null ? {} : { pageUrl: url }) };
}

// Only for a directory's config file: what the pane should say about the save (#2624). Best-effort —
// the write has already landed, so a report that cannot be built is left out, never a failed save.
function dirConfigReportFor(file: string, text: string, onDirConfigWritten: BrowseDeps["onDirConfigWritten"]): { dirConfig?: DirConfigSaveReport } {
  const dir = dirConfigDirOf(file);
  if (dir === null) return {};
  try {
    onDirConfigWritten?.(dir);
  } catch (err) {
    console.warn("[files] telling the views about a saved directory config failed", err);
  }
  try {
    return { dirConfig: dirConfigSaveReport(text, dirConfigDetail(dir).source) };
  } catch {
    return {};
  }
}

function mountWriteRoute(app: Express, { defaultCwd, backupRoot, onDirConfigWritten }: BrowseDeps): void {
  // Conditional write. `baseVersion` is the version the editor loaded (null = "I expect no
  // file here"); it is REQUIRED, because an optional one is a blind-write escape hatch and
  // blind writes are what this endpoint stopped doing. A mismatch answers 409 with the
  // version now on disk, which the caller can re-send to overwrite deliberately.
  app.put("/api/files/browse/write", (req, res) => {
    const abs = containedForChange(req, res, defaultCwd);
    if (!abs) return;
    const body = requestBody(req.body);
    const text = body.text;
    const baseVersion = body.baseVersion;
    if (typeof text !== "string") return res.status(400).json({ error: "body.text (string) required" });
    if (baseVersion !== null && typeof baseVersion !== "string") return res.status(400).json({ error: "body.baseVersion (string|null) required" });
    if (Buffer.byteLength(text, "utf8") > MAX_EDIT_BYTES) return res.status(413).json({ error: "content too large" });
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) return res.status(400).json({ error: "path is a directory" });
      const recheck = recheckForChange(req, defaultCwd);
      // ONE read for the text check, the version and the backup, each of which would otherwise read
      // whatever the path led to by then — and a backup of an outside file is served back by
      // `GET /browse/backup` under the inside file's name.
      const onDisk = readOnDisk(abs, recheck);
      if (onDisk.kind === "escaped") return res.status(403).json(ESCAPES_ROOT);
      // Never write TEXT over content that is not text. This route only ever receives a string, so
      // overwriting a spreadsheet with one is always a loss — and the editor cannot be the only
      // thing stopping it: it reached here with an EMPTY buffer through Ctrl+S and "Overwrite
      // anyway", and truncated a 324-byte xlsx to 0 (CodeRabbit on #2038). Refused BEFORE
      // the backup below, which reads with "utf8" and would bank a damaged copy of the very file it
      // is meant to protect.
      if (onDisk.kind === "file" && losslessText(onDisk.bytes) === null) {
        return res.status(415).json({ error: "this file cannot be edited as text", kind: "binary" });
      }
      const versionOnDisk = versionOf(onDisk);
      if (versionOnDisk !== baseVersion) return res.status(409).json({ error: "file changed on disk", version: versionOnDisk });
      // What is about to be replaced, banked before it is. Best-effort: a backup that can't be
      // written must not turn into a refusal to save.
      if (onDisk.kind === "file") storeBackup(abs, onDisk.bytes.toString("utf8"), backupRoot);
      const bytes = Buffer.from(text, "utf8");
      if (writeVerified(abs, bytes, recheck) === "escaped") return res.status(403).json(ESCAPES_ROOT);
      // The LEXICAL path, not `abs`: containment resolved symlinks to decide the write was allowed,
      // but a view is keyed by the cwd string it launched with, and the signal is matched exactly —
      // a project opened through a symlink would never hear about its own config (#1002).
      const asRequested = path.resolve(browseBase(req, defaultCwd), browseRel(req));
      res.json({ ok: true, version: versionOfBytes(bytes), ...dirConfigReportFor(asRequested, text, onDirConfigWritten) });
    } catch {
      res.status(500).json({ error: "failed to write file" });
    }
  });
}

function mountBackupRoute(app: Express, { defaultCwd, backupRoot }: BrowseDeps): void {
  // Bank a buffer the CLIENT is about to discard — the conflict banner's "Reload", where the
  // content being dropped only ever existed in the editor. Nothing else can save it.
  app.put("/api/files/browse/backup", (req, res) => {
    const abs = containedForBackupChange(req, res, defaultCwd);
    if (!abs) return;
    const { text } = requestBody(req.body);
    if (typeof text !== "string") return res.status(400).json({ error: "body.text (string) required" });
    if (Buffer.byteLength(text, "utf8") > MAX_EDIT_BYTES) return res.status(413).json({ error: "content too large" });
    // `stored` means the store holds this text now: true for a copy it already had, false when the
    // write failed — which the client must hear, since it banks text it is about to throw away.
    storeBackup(abs, text, backupRoot);
    res.json({ stored: backupHolds(abs, text, backupRoot) });
  });

  // The file's history (#2574): the generations above, newest first, and one of them by id.
  app.get("/api/files/browse/backups", (req, res) => {
    const abs = containedForBackup(req, res, defaultCwd);
    if (!abs) return;
    res.json({ backups: listBackups(abs, backupRoot) });
  });

  app.get("/api/files/browse/backup", (req, res) => {
    const abs = containedForBackup(req, res, defaultCwd);
    if (!abs) return;
    const id = req.query.id;
    const text = typeof id === "string" ? readBackup(abs, backupRoot, id) : null;
    if (text === null) return res.status(404).json({ error: "no such backup" });
    res.json({ text });
  });
}
