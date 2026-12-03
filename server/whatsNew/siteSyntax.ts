// What a guide page carries for the Jekyll site alone. The app renders the same markdown with marked,
// which knows none of it and prints it as text, so it is taken out before a page is shown in the app.

// A kramdown attribute list on a line of its own (`{: .no_toc }`, `{: .note }`, `{: #anchor }`,
// `{:toc}`), and the unindented `- TOC` item that `{:toc}` replaces with the page's contents.
const KRAMDOWN_ATTRIBUTES = /^\s*\{:.*\}\s*$/;
const TOC_PLACEHOLDER = /^[-*] TOC\s*$/;
// A fenced code block opens and closes on a run of three or more backticks or tildes, indented at
// most three spaces; it closes on the same character, at least as long as the run that opened it.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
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

const closes = (run: string, openFence: string): boolean => run.charAt(0) === openFence.charAt(0) && run.length >= openFence.length;

function scanLine(scan: FenceScan, line: string): FenceScan {
  const run = FENCE.exec(line)?.[1];
  if (scan.openFence !== null) {
    scan.kept.push(line);
    return run !== undefined && closes(run, scan.openFence) ? { ...scan, openFence: null } : scan;
  }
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
