// What a guide page carries for the Jekyll site alone. The app renders the same markdown with marked,
// which knows none of it and prints it as text, so it is taken out before a page is shown in the app.

// A kramdown attribute list on a line of its own (`{: .no_toc }`, `{: .note }`, `{: #anchor }`,
// `{:toc}`), and the unindented `- TOC` item that `{:toc}` replaces with the page's contents.
const KRAMDOWN_ATTRIBUTES = /^\s*\{:.*\}\s*$/;
const TOC_PLACEHOLDER = /^[-*] TOC\s*$/;
// A fenced code block (CommonMark): it opens on a run of three or more backticks or tildes indented at
// most three spaces, after which a backtick run may not carry another backtick; it closes on a run of
// the same character at least as long, followed by nothing but spaces or tabs.
const FENCE_RUN = /^ {0,3}(`{3,}|~{3,})/;
const BLANK_REST = /^[ \t]*\r?$/;

interface FenceLine {
  run: string;
  /** What follows the run on the line. */
  rest: string;
}

function fenceLine(line: string): FenceLine | undefined {
  const match = FENCE_RUN.exec(line);
  const run = match?.[1];
  return match === null || run === undefined ? undefined : { run, rest: line.slice(match[0].length) };
}
// The site is served at its domain root (docs/CNAME; pages.yml builds with that empty base path),
// so on the published page this renders as nothing.
// Jekyll runs Liquid before Markdown, so it does so inside a code block too, and so does this.
const SITE_BASEURL = /\{\{\s*site\.baseurl\s*\}\}/g;

interface FenceScan {
  kept: string[];
  /** The run that opened the code block the scan is inside, or null outside one. */
  openFence: string | null;
}

const isSiteMarker = (line: string): boolean => KRAMDOWN_ATTRIBUTES.test(line) || TOC_PLACEHOLDER.test(line);

function openingRun(line: string): string | undefined {
  const fence = fenceLine(line);
  if (fence === undefined) return undefined;
  return fence.run.startsWith("`") && fence.rest.includes("`") ? undefined : fence.run;
}

function closes(line: string, openFence: string): boolean {
  const fence = fenceLine(line);
  if (fence === undefined || !BLANK_REST.test(fence.rest)) return false;
  return fence.run.charAt(0) === openFence.charAt(0) && fence.run.length >= openFence.length;
}

function scanLine(scan: FenceScan, line: string): FenceScan {
  if (scan.openFence !== null) {
    scan.kept.push(line);
    return closes(line, scan.openFence) ? { ...scan, openFence: null } : scan;
  }
  const run = openingRun(line);
  if (run !== undefined) {
    scan.kept.push(line);
    return { ...scan, openFence: run };
  }
  if (!isSiteMarker(line)) scan.kept.push(line);
  return scan;
}

/** The lines only the site understands taken out, everywhere but inside a fenced code block. */
export const withoutSiteMarkers = (markdown: string): string => markdown.split("\n").reduce<FenceScan>(scanLine, { kept: [], openFence: null }).kept.join("\n");

export const withoutSiteVariables = (markdown: string): string => markdown.replace(SITE_BASEURL, "");

/** The markdown as the app should see it: Jekyll-only lines dropped, site variables filled in. */
export const withoutSiteSyntax = (markdown: string): string => withoutSiteMarkers(withoutSiteVariables(markdown));
