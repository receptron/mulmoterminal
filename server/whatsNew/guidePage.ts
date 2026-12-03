// A dated setup guide (docs/guide/<lang>/v<version>.md) turned into what the What's new dialog shows.
//
// The pages are written for the Jekyll site: front matter on top, the title repeated as an H1, and
// links relative to the page (`../images/x.png`, `features.html#a`). The dialog is not on that site,
// so every relative link is resolved against where the page is published — that is also what lets
// its screenshots load from the one origin the dialog trusts — and what only the site understands is
// taken out (siteSyntax.ts).
import { GUIDE_SITE_ORIGIN, type GuideLanguage, type WhatsNewEntry } from "../../common/whatsNew.js";
import { withoutSiteSyntax } from "./siteSyntax.js";

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;
const TITLE_KEY = "title";
// `](target)` or `](target "title")` — the markdown link and image forms these pages use. The
// title, when there is one, follows the first space.
const LINK_BODY = /\]\(([^)]*)\)/g;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export const guidePageUrl = (language: GuideLanguage, version: string): string => `${GUIDE_SITE_ORIGIN}/guide/${language}/v${version}.html`;

const QUOTES = ['"', "'"];

const unquote = (value: string): string => {
  const trimmed = value.trim();
  const first = trimmed.charAt(0);
  const quoted = trimmed.length >= 2 && QUOTES.includes(first) && trimmed.endsWith(first);
  return quoted ? trimmed.slice(1, -1) : trimmed;
};

/** The value of `key:` in a page's front matter, unquoted, or null when the key is absent. */
export function frontMatterValue(frontMatter: string, key: string): string | null {
  const prefix = `${key}:`;
  const line = frontMatter.split(/\r?\n/).find((candidate) => candidate.startsWith(prefix));
  return line === undefined ? null : unquote(line.slice(prefix.length));
}

const titleOf = (frontMatter: string): string | null => frontMatterValue(frontMatter, TITLE_KEY);

// The site shows the title above the page, so the page repeats it as an H1; the dialog shows it once.
const withoutLeadingHeading = (body: string): string => {
  const trimmed = body.trimStart();
  if (!trimmed.startsWith("# ")) return body;
  const lineEnd = trimmed.indexOf("\n");
  return lineEnd < 0 ? "" : trimmed.slice(lineEnd + 1);
};

function resolveTarget(target: string, pageUrl: string): string {
  if (HAS_SCHEME.test(target)) return target;
  try {
    return new URL(target, pageUrl).href;
  } catch {
    return target;
  }
}

function absoluteLink(linkBody: string, pageUrl: string): string {
  const titleStart = linkBody.indexOf(" ");
  const target = titleStart < 0 ? linkBody : linkBody.slice(0, titleStart);
  const title = titleStart < 0 ? "" : linkBody.slice(titleStart);
  return `](${resolveTarget(target, pageUrl)}${title})`;
}

const absoluteLinks = (markdown: string, pageUrl: string): string => markdown.replace(LINK_BODY, (_match, linkBody: string) => absoluteLink(linkBody, pageUrl));

export interface GuidePage {
  /** The front matter's `title:`, or null when there is none. */
  title: string | null;
  /** The front matter's text without its fences; empty when the page has none. */
  frontMatter: string;
  markdown: string;
}

/** Any guide page as the app shows it: links resolved against `pageUrl`, where it is published, and Jekyll-only syntax taken out. */
export function toGuidePage(source: string, pageUrl: string): GuidePage {
  const match = FRONT_MATTER.exec(source);
  const frontMatter = match?.[1] ?? "";
  const body = withoutSiteSyntax(match ? source.slice(match[0].length) : source);
  return { title: match ? titleOf(frontMatter) : null, frontMatter, markdown: absoluteLinks(withoutLeadingHeading(body), pageUrl).trim() };
}

export function toWhatsNewEntry(source: string, language: GuideLanguage, version: string): WhatsNewEntry {
  const url = guidePageUrl(language, version);
  const { title, markdown } = toGuidePage(source, url);
  return { version, title: title || version, markdown, url };
}
