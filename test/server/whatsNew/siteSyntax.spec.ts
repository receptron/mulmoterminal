// @vitest-environment node
import { describe, it, expect } from "vitest";
import { withoutSiteMarkers, withoutSiteSyntax, withoutSiteVariables } from "../../../server/whatsNew/siteSyntax.js";

describe("withoutSiteMarkers", () => {
  it.each([
    ["{: .no_toc }", ""],
    ["  {:toc}  ", ""],
    ["{: .note }", ""],
    ["{: #header-icons }", ""],
    ["{: .no_toc }\r", ""],
    ["- TOC", ""],
    ["* TOC", ""],
    ["- TOC of the grid", "- TOC of the grid"],
    ["text {: .x }", "text {: .x }"],
    ["{ not kramdown }", "{ not kramdown }"],
    ["`{: .no_toc }` in code", "`{: .no_toc }` in code"],
    ["a\n{: .no_toc }\nb", "a\nb"],
    ["", ""],
  ])("%j -> %j", (input, output) => {
    expect(withoutSiteMarkers(input)).toBe(output);
  });
});

describe("withoutSiteVariables", () => {
  it.each([
    ["[a]({{ site.baseurl }}/guide/en/a.html)", "[a](/guide/en/a.html)"],
    ["{{site.baseurl}}/x and {{  site.baseurl  }}/y", "/x and /y"],
    ["{{ site.title }}", "{{ site.title }}"],
    ["no variables", "no variables"],
  ])("%j -> %j", (input, output) => {
    expect(withoutSiteVariables(input)).toBe(output);
  });
});

describe("withoutSiteSyntax", () => {
  it("does both", () => {
    expect(withoutSiteSyntax("# T\n{: .no_toc }\n[a]({{ site.baseurl }}/b.html)\n{: .note }")).toBe("# T\n[a](/b.html)");
  });
});
