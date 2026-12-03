// @vitest-environment node
import { describe, it, expect } from "vitest";
import { toFeatureListPage, withoutSiteMarkers } from "../../../server/featureList/page.js";
import { parseFeatureListPage } from "../../../common/featureList.js";

const PAGE = `---
title: Feature list — everything MulmoTerminal does today
nav_title: Feature list
as_of: 15.8.0
---

# Feature list
{: .no_toc }

Intro, see [ChangeLog](https://example.com/log).

- TOC
{:toc}

## Grid

More: [Basics](basics.html) · [Order](ordering.html#a)

- One
- Two
`;

describe("toFeatureListPage", () => {
  const page = toFeatureListPage(PAGE, "en");

  it("titles the page with the short navigation title and reads as_of", () => {
    expect(page.title).toBe("Feature list");
    expect(page.asOf).toBe("15.8.0");
  });

  it("drops the front matter, the repeated heading and the Jekyll-only lines", () => {
    expect(page.markdown.startsWith("Intro,")).toBe(true);
    expect(page.markdown).not.toMatch(/\{:|^- TOC$|as_of/m);
    expect(page.markdown).toContain("- One\n- Two");
  });

  it("resolves links against the published page", () => {
    expect(page.markdown).toContain("[Basics](https://www.mulmoterminal.com/guide/en/basics.html)");
    expect(page.markdown).toContain("[Order](https://www.mulmoterminal.com/guide/en/ordering.html#a)");
    expect(page.markdown).toContain("[ChangeLog](https://example.com/log)");
    expect(page.url).toBe("https://www.mulmoterminal.com/guide/en/feature-list.html");
  });

  it("reads a Japanese page under ja", () => {
    expect(toFeatureListPage("[a](basics.html)", "ja")).toEqual({
      title: "",
      asOf: null,
      markdown: "[a](https://www.mulmoterminal.com/guide/ja/basics.html)",
      url: "https://www.mulmoterminal.com/guide/ja/feature-list.html",
    });
  });

  it("falls back to the full title when there is no nav_title", () => {
    expect(toFeatureListPage("---\ntitle: Long\n---\nBody", "en").title).toBe("Long");
  });

  it("handles an empty page", () => {
    expect(toFeatureListPage("", "en")).toMatchObject({ title: "", asOf: null, markdown: "" });
  });
});

describe("withoutSiteMarkers", () => {
  it.each([
    ["{: .no_toc }", ""],
    ["  {:toc}  ", ""],
    ["- TOC", ""],
    ["* TOC", ""],
    ["- TOC of the grid", "- TOC of the grid"],
    ["text {: .x }", "text {: .x }"],
    ["{ not kramdown }", "{ not kramdown }"],
    ["a\n{: .no_toc }\nb", "a\nb"],
  ])("%j -> %j", (input, output) => {
    expect(withoutSiteMarkers(input)).toBe(output);
  });
});

describe("parseFeatureListPage", () => {
  it("accepts a page, with or without as_of", () => {
    expect(parseFeatureListPage({ title: "T", asOf: "1.0.0", markdown: "m", url: "u" })).toEqual({ title: "T", asOf: "1.0.0", markdown: "m", url: "u" });
    expect(parseFeatureListPage({ title: "T", asOf: null, markdown: "m", url: "u" })?.asOf).toBeNull();
    expect(parseFeatureListPage({ title: "T", markdown: "m", url: "u" })?.asOf).toBeNull();
  });

  it.each([null, undefined, "page", 1, [], {}, { title: 1, markdown: "m", url: "u" }, { title: "T", url: "u" }, { title: "T", markdown: "m" }])(
    "refuses %j",
    (body) => {
      expect(parseFeatureListPage(body)).toBeNull();
    },
  );
});
