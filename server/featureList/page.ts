// docs/guide/<lang>/feature-list.md turned into what Settings' Feature list tab shows.
import { featureListUrl, type FeatureListPage } from "../../common/featureList.js";
import type { GuideLanguage } from "../../common/whatsNew.js";
import { frontMatterValue, toGuidePage } from "../whatsNew/guidePage.js";

// Lines only the Jekyll site understands: a kramdown attribute list (`{: .no_toc }`, `{:toc}`) and
// the `- TOC` item `{:toc}` replaces with the page's contents. Anywhere else they are printed as text.
const KRAMDOWN_ATTRIBUTES = /^\{:.*\}$/;
const TOC_PLACEHOLDER = /^[-*] TOC$/;

const isSiteMarker = (line: string): boolean => {
  const trimmed = line.trim();
  return KRAMDOWN_ATTRIBUTES.test(trimmed) || TOC_PLACEHOLDER.test(trimmed);
};

export const withoutSiteMarkers = (markdown: string): string =>
  markdown
    .split("\n")
    .filter((line) => !isSiteMarker(line))
    .join("\n");

export function toFeatureListPage(source: string, language: GuideLanguage): FeatureListPage {
  const url = featureListUrl(language);
  const page = toGuidePage(source, url);
  return {
    title: frontMatterValue(page.frontMatter, "nav_title") ?? page.title ?? "",
    asOf: frontMatterValue(page.frontMatter, "as_of"),
    markdown: withoutSiteMarkers(page.markdown).trim(),
    url,
  };
}
