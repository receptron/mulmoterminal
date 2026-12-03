// @vitest-environment node
// The guide pages the app renders itself — the feature list in Settings' Help group (#3809) and the
// dated release guides in the What's new dialog and Settings' release notes (#3817) — are converted
// here from the real files, as the app converts them. A page whose edit would reach the app as Jekyll
// or Liquid syntax printed as text, or as a link relative to a page the app is not on, fails here.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toFeatureListPage } from "../../server/featureList/page.js";
import { toWhatsNewEntry } from "../../server/whatsNew/guidePage.js";

const LANGUAGES = ["en", "ja"] as const;
const RELEASE_PAGE = /^v(\d+\.\d+\.\d+)\.md$/;
const LINK_TARGET = /\]\(([^)\s]*)/g;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// Failing here means a line the site understands and the app prints: a kramdown `{: ...}` mid-line,
// or a Liquid tag. Write it as plain markdown, or teach server/whatsNew/siteSyntax.ts to drop it.
const SITE_SYNTAX = /\{:|\{%|\{\{/;

const read = (language: string, file: string): string => readFileSync(join(process.cwd(), "docs", "guide", language, file), "utf8");
const relativeLinks = (markdown: string): string[] =>
  [...markdown.matchAll(LINK_TARGET)].map(([, target]) => target ?? "").filter((target) => !HAS_SCHEME.test(target));

describe.each(LANGUAGES)("the %s feature list as the app shows it", (language) => {
  const page = toFeatureListPage(read(language, "feature-list.md"), language);

  it("has a title, an as_of and a body", () => {
    expect(page.title).not.toBe("");
    expect(page.asOf).toMatch(/^\d+\.\d+\.\d+$/);
    expect(page.markdown.length).toBeGreaterThan(0);
  });

  it("carries no Jekyll-only syntax", () => {
    expect(page.markdown).not.toMatch(SITE_SYNTAX);
  });

  it("links only to absolute targets", () => {
    expect(relativeLinks(page.markdown)).toEqual([]);
  });
});

describe.each(LANGUAGES)("the %s release guides as the app shows them", (language) => {
  const pages = readdirSync(join(process.cwd(), "docs", "guide", language)).flatMap((file) => {
    const version = RELEASE_PAGE.exec(file)?.[1];
    return version === undefined ? [] : [{ file, entry: toWhatsNewEntry(read(language, file), language, version) }];
  });

  it("finds the release guides", () => {
    expect(pages.length).toBeGreaterThan(0);
  });

  it("carry no Jekyll-only syntax", () => {
    expect(pages.filter(({ entry }) => SITE_SYNTAX.test(entry.markdown)).map(({ file }) => file)).toEqual([]);
  });

  it("link only to absolute targets", () => {
    expect(pages.flatMap(({ file, entry }) => relativeLinks(entry.markdown).map((target) => `${file}: ${target}`))).toEqual([]);
  });
});
