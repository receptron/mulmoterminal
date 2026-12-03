// What a guide page carries for the Jekyll site alone. The app renders the same markdown with marked,
// which knows none of it and prints it as text, so it is taken out before a page is shown in the app.

// A kramdown attribute list on a line of its own (`{: .no_toc }`, `{: .note }`, `{: #anchor }`,
// `{:toc}`), and the `- TOC` item that `{:toc}` replaces with the page's contents.
const KRAMDOWN_ATTRIBUTES = /^\{:.*\}$/;
const TOC_PLACEHOLDER = /^[-*] TOC$/;
// The site sets no `baseurl` (docs/_config.yml), so on the published page this renders as nothing.
const SITE_BASEURL = /\{\{\s*site\.baseurl\s*\}\}/g;

const isSiteMarker = (line: string): boolean => {
  const trimmed = line.trim();
  return KRAMDOWN_ATTRIBUTES.test(trimmed) || TOC_PLACEHOLDER.test(trimmed);
};

export const withoutSiteMarkers = (markdown: string): string =>
  markdown
    .split("\n")
    .filter((line) => !isSiteMarker(line))
    .join("\n");

export const withoutSiteVariables = (markdown: string): string => markdown.replace(SITE_BASEURL, "");

/** The markdown as the app should see it: Jekyll-only lines dropped, site variables filled in. */
export const withoutSiteSyntax = (markdown: string): string => withoutSiteMarkers(withoutSiteVariables(markdown));
