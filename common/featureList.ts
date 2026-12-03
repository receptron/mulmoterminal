// What GET /api/feature-list answers: the guide's list of everything MulmoTerminal does, shown in
// Settings' Help group so a feature nobody stumbled on can still be found (#3809).

import { isRecord } from "./isRecord.js";
import { GUIDE_SITE_ORIGIN, type GuideLanguage } from "./whatsNew.js";

export interface FeatureListPage {
  title: string;
  /** The release the list was last brought up to date for, from its `as_of:`; null when it has none. */
  asOf: string | null;
  markdown: string;
  /** The same page on the published guide site. */
  url: string;
}

export const featureListUrl = (language: GuideLanguage): string => `${GUIDE_SITE_ORIGIN}/guide/${language}/feature-list.html`;

/** The page, or null when the body is not one. */
export function parseFeatureListPage(body: unknown): FeatureListPage | null {
  if (!isRecord(body)) return null;
  const { title, asOf, markdown, url } = body;
  if (typeof title !== "string" || typeof markdown !== "string" || typeof url !== "string") return null;
  return { title, asOf: typeof asOf === "string" ? asOf : null, markdown, url };
}
