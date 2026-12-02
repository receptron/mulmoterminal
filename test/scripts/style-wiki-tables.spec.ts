// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripCssComments } from "../helpers/cssSource";

// A wiki page and an agent's reply are both markdown this app renders, and their table rules are
// shared so a page's table is not left with no borders, padding or header row. jsdom does no
// layout, so these pin the rules themselves: every table rule a reply has, the wiki has too.
const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");

interface CssRule {
  selectors: string[];
  body: string;
}

/** Every innermost rule (one holding declarations, not other rules), at any nesting depth. */
function leafRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  let boundary = -1;
  let open: { at: number; selectorText: string } | null = null;
  [...css].forEach((ch, index) => {
    if (ch === "{") {
      open = { at: index, selectorText: css.slice(boundary + 1, index) };
      boundary = index;
    } else if (ch === "}") {
      if (open) rules.push({ selectors: open.selectorText.split(",").map((selector) => selector.trim()), body: css.slice(open.at + 1, index).trim() });
      open = null;
      boundary = index;
    } else if (ch === ";" && !open) {
      boundary = index;
    }
  });
  return rules;
}

const rules = leafRules(stripCssComments(readFileSync(path.join(srcDir, "style.css"), "utf8")));

describe("wiki table rules", () => {
  it("finds the reply's table rules, so the comparison below is not vacuous", () => {
    expect(rules.filter((rule) => rule.selectors.some((selector) => /^\.md-prose (table|th|td)$/.test(selector)))).not.toHaveLength(0);
  });

  it.each(["table", "th", "td"])("gives .wiki-body %s every rule .md-prose has", (element) => {
    rules
      .filter((rule) => rule.selectors.includes(`.md-prose ${element}`))
      .forEach((rule) => {
        expect({ selectors: rule.selectors, body: rule.body }).toEqual({
          selectors: expect.arrayContaining([`.wiki-body ${element}`]),
          body: rule.body,
        });
      });
  });

  it("gives wiki table cells a width floor, so a short label column is not squeezed until it wraps", () => {
    const floors = rules.filter((rule) => rule.selectors.includes(".wiki-body td") && /min-width:\s*\d/.test(rule.body));
    expect(floors).toHaveLength(1);
    expect(floors[0].selectors).toContain(".wiki-body th");
  });
});

describe("wiki screen font", () => {
  // tailwind.css ships without preflight and nothing sets a font on html/body, so a screen that
  // does not name one renders in the browser's default serif.
  it("names the sans family on the overlay's root", () => {
    const source = readFileSync(path.join(srcDir, "components", "WikiBrowseOverlay.vue"), "utf8");
    const rootStart = source.indexOf("<div", source.indexOf("<template>"));
    const rootTag = source.slice(rootStart, source.indexOf(">", rootStart));
    expect(rootTag).toContain('v-if="isOpen"');
    expect(rootTag).toMatch(/\bfont-sans\b/);
  });
});
