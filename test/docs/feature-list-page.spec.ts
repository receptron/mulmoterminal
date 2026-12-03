// @vitest-environment node
// The feature list is shown inside the app, in Settings' Help group (#3809), not only on the docs
// site. Converting the real pages here stops a release whose edit would reach the app as Jekyll
// syntax printed as text or as a link relative to a page the app is not on.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toFeatureListPage } from "../../server/featureList/page.js";

const LANGUAGES = ["en", "ja"] as const;
const LINK_TARGET = /\]\(([^)\s]*)/g;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

describe.each(LANGUAGES)("the %s feature list as the app shows it", (language) => {
  const page = toFeatureListPage(readFileSync(join(process.cwd(), "docs", "guide", language, "feature-list.md"), "utf8"), language);

  it("has a title, an as_of and a body", () => {
    expect(page.title).not.toBe("");
    expect(page.asOf).toMatch(/^\d+\.\d+\.\d+$/);
    expect(page.markdown.length).toBeGreaterThan(0);
  });

  it("carries no Jekyll-only syntax", () => {
    // Failing here means a line the site understands and the app prints: a kramdown `{: ...}` mid-line,
    // or a Liquid tag. Write it as plain markdown, or teach server/featureList/page.ts to drop it.
    expect(page.markdown).not.toMatch(/\{:|\{%|\{\{/);
  });

  it("links only to absolute targets", () => {
    const relative = [...page.markdown.matchAll(LINK_TARGET)].map(([, target]) => target ?? "").filter((target) => !HAS_SCHEME.test(target));
    expect(relative).toEqual([]);
  });
});
