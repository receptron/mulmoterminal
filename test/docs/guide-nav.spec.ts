// @vitest-environment node
// The guide's side menu groups each language's pages under categories (#3607). A page whose `parent`
// is the language itself, or a category that does not exist, lands at the top of the menu or nowhere —
// and the build does not fail either way. Every release adds a page, so this is where the next one
// that forgets `parent: ChangeLog` is stopped.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RELEASE_CATEGORY = "ChangeLog";
// Each language's categories, in the order its menu shows them. Discovered from the files alone, a
// renamed or dropped category would pass as long as its pages followed it.
const LANGUAGES = [
  { language: "en", languageTitle: "English", expected: ["Essentials", "Terminals and agents", "Settings", "Extensions", "Comparisons", RELEASE_CATEGORY] },
  { language: "ja", languageTitle: "日本語", expected: ["基本機能", "ターミナル周り", "設定", "拡張機能", "比較", RELEASE_CATEGORY] },
];

/** A front-matter key's value, or null when the page does not set it. */
function frontMatterValue(page: string, key: string): string | null {
  const frontMatter = /^---\n([\s\S]*?)\n---/.exec(page)?.[1] ?? "";
  const line = frontMatter.split("\n").find((candidate) => candidate.startsWith(`${key}:`));
  return line === undefined ? null : line.slice(key.length + 1).trim();
}

const pagesOf = (language: string): { name: string; text: string }[] =>
  readdirSync(join(process.cwd(), "docs", "guide", language))
    .filter((name) => name.endsWith(".md") && name !== "index.md")
    .map((name) => ({ name, text: readFileSync(join(process.cwd(), "docs", "guide", language, name), "utf8") }));

describe.each(LANGUAGES)("the $language side menu", ({ language, languageTitle, expected }) => {
  const pages = pagesOf(language);
  const categories = pages.filter(({ text }) => frontMatterValue(text, "has_children") === "true" && frontMatterValue(text, "parent") === languageTitle);
  const categoryTitles = categories.flatMap(({ text }) => frontMatterValue(text, "title") ?? []);

  it("has exactly its categories, in their order", () => {
    const byOrder = [...categories].sort((a, b) => Number(frontMatterValue(a.text, "nav_order")) - Number(frontMatterValue(b.text, "nav_order")));
    expect(byOrder.map(({ text }) => frontMatterValue(text, "title"))).toEqual(expected);
    const orders = categories.map(({ text }) => frontMatterValue(text, "nav_order"));
    expect(new Set(orders).size).toBe(orders.length);
  });

  it("puts every other page in one of its categories", () => {
    const misplaced = pages
      .filter((page) => !categories.includes(page))
      .flatMap(({ name, text }) => {
        const parent = frontMatterValue(text, "parent");
        const grandParent = frontMatterValue(text, "grand_parent");
        return parent !== null && categoryTitles.includes(parent) && grandParent === languageTitle
          ? []
          : [`${name}: parent ${parent}, grand_parent ${grandParent}`];
      });
    expect(misplaced).toEqual([]);
  });

  it("puts every release page under ChangeLog", () => {
    const releasePages = pages.filter(({ name }) => /^v\d+\.\d+\.\d+\.md$/.test(name));
    expect(releasePages.length).toBeGreaterThan(0);
    expect(releasePages.filter(({ text }) => frontMatterValue(text, "parent") !== RELEASE_CATEGORY).map(({ name }) => name)).toEqual([]);
  });
});

describe("frontMatterValue", () => {
  it.each([
    ["---\ntitle: x\nparent: English\n---\nparent: no", "parent", "English"],
    ["---\ntitle: x\n---\n", "parent", null],
    ["no front matter\nparent: English", "parent", null],
    ["---\ngrand_parent: 日本語\n---\n", "grand_parent", "日本語"],
  ])("%j %s -> %j", (page, key, value) => {
    expect(frontMatterValue(page, key)).toBe(value);
  });
});
