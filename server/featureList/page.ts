// docs/guide/<lang>/feature-list.md turned into what Settings' Feature list tab shows.
import { featureListUrl, type FeatureListPage } from "../../common/featureList.js";
import type { GuideLanguage } from "../../common/whatsNew.js";
import { frontMatterValue, toGuidePage } from "../whatsNew/guidePage.js";

export function toFeatureListPage(source: string, language: GuideLanguage): FeatureListPage {
  const url = featureListUrl(language);
  const page = toGuidePage(source, url);
  return {
    title: frontMatterValue(page.frontMatter, "nav_title") ?? page.title ?? "",
    asOf: frontMatterValue(page.frontMatter, "as_of"),
    markdown: page.markdown,
    url,
  };
}
