// What the gateway passes on of a remote's BYTES response (#3506), and how it rewrites a rendered
// document's links into the host's namespace. Pure.
//
// The bytes are a file from the other machine, served under this server's origin. What keeps a file
// from running here is the remote's own policy, so it is passed on unchanged and required: every
// response says `nosniff`, and every one but a PDF or media says `sandbox` too — the same split the
// remote's raw route makes (server/backends/files/files.ts), because a browser will not open those
// sandboxed. A response that does not say so is refused rather than served without it, and so is a
// sandbox loosened past what the remote ever sends: `allow-same-origin` beside `allow-scripts` would
// run the remote's document as THIS origin.

import { MD_PREVIEW_EMBED_PARAM } from "../../../common/mdPreviewMessage.js";
import { wantsMdPreviewEmbed } from "../../files/mdPreviewEmbed.js";

export const BYTES_SEGMENT = "/bytes";

/** The response headers carried back, and nothing else of the remote's (no cookie, no cache rule). */
const PASSED_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "content-disposition",
  "content-security-policy",
  "x-content-type-options",
  "referrer-policy",
] as const;

const UNSANDBOXED_TYPES = [/^application\/pdf\b/i, /^audio\//i, /^video\//i];

export type BytesPlan = { ok: true; headers: Record<string, string>; rendered: boolean } | { ok: false; reason: string };

// The only allowance the remote's sandboxes carry (server/files/mdPreviewEmbed.ts). Listed rather than
// banned one by one, so a token nobody thought of is refused instead of passed.
const PERMITTED_SANDBOX_ALLOWANCES: ReadonlySet<string> = new Set(["allow-scripts"]);

const sandboxDirectives = (policy: string): string[][] =>
  policy
    .split(";")
    .map((directive) => directive.trim().toLowerCase().split(/\s+/))
    .filter((tokens) => tokens[0] === "sandbox");

/** Whether a policy keeps the document in an opaque origin: a `sandbox` directive, and none that
 *  allows more than scripts. */
export const sandboxes = (policy: string): boolean => {
  const directives = sandboxDirectives(policy);
  return directives.length > 0 && directives.every((tokens) => tokens.slice(1).every((token) => PERMITTED_SANDBOX_ALLOWANCES.has(token)));
};

/** What to send back for a remote response with these headers, or why not to send it at all. */
export function bytesPlan(header: (name: string) => string | null): BytesPlan {
  const type = header("content-type");
  if (!type) return { ok: false, reason: "the remote named no content type" };
  if (header("x-content-type-options")?.trim().toLowerCase() !== "nosniff") return { ok: false, reason: "the remote did not say nosniff" };
  const unsandboxed = UNSANDBOXED_TYPES.some((pattern) => pattern.test(type));
  if (!unsandboxed && !sandboxes(header("content-security-policy") ?? "")) return { ok: false, reason: "the remote did not sandbox this response" };
  const headers = Object.fromEntries(
    PASSED_HEADERS.flatMap((name) => {
      const value = header(name);
      return value === null ? [] : [[name, value]];
    }),
  );
  return { ok: true, headers: { ...headers, "cache-control": "no-store" }, rendered: /^text\/html\b/i.test(type) };
}

// The links a rendered document makes to the remote's own files: its pictures, through the raw route
// (server/files/mdImageSrc.ts). Pointed at this host's bytes, they load the remote's file; left alone
// they would load this machine's file at the same path.
const RAW_LINK = /(["'(])\/api\/files\/raw\?/g;

const BROWSE_ROUTES = "/api/files/browse/";

/** Whether this path of the remote answers a document for a tab of its own, with a toolbar, and not one for the pane's frame. */
export function isTabDocument(path: string): boolean {
  const { pathname, searchParams } = new URL(path, "https://remote.invalid");
  return pathname.startsWith(BROWSE_ROUTES) && !wantsMdPreviewEmbed(searchParams.get(MD_PREVIEW_EMBED_PARAM));
}

// Such a document carries the file's source too, for the reader to see and to copy as it is: from its toolbar, which holds
// the text copied, to the end of the <pre> beside it. They open the <body> and hold no tag of the file's
// (server/files/renderedTabTools.ts). In any other document these marks can only be the file's own HTML.
const SOURCE_OPENS = /<body><div class="tab-tools"/;
const SOURCE_CLOSES = "</pre>";

/** Where the file's source is in a tab's document, as `[from, to)`: empty when it carries none. */
function sourceIn(html: string): [number, number] {
  const from = html.search(SOURCE_OPENS);
  const closes = from < 0 ? -1 : html.indexOf(SOURCE_CLOSES, from);
  return closes < 0 ? [0, 0] : [from, closes];
}

/** A rendered document from `host`, with its links to the remote's files kept on that host. `isTab`: see `isTabDocument`. */
export function rewriteRenderedDoc(html: string, host: string, isTab: boolean): string {
  const onHost = (part: string): string => part.replace(RAW_LINK, `$1/remote/${host}${BYTES_SEGMENT}/api/files/raw?`);
  const [from, to] = isTab ? sourceIn(html) : [0, 0];
  return [onHost(html.slice(0, from)), html.slice(from, to), onHost(html.slice(to))].join("");
}
