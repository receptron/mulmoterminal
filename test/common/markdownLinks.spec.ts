import { describe, it, expect } from "vitest";
import { markdownLinks } from "../../common/markdownLinks";

const destinations = (text: string): string[] => markdownLinks(text).map((link) => link.destination);

describe("inline markdown links", () => {
  it("reads bare, bracketed and spaced destinations", () => {
    expect(destinations("[a](a.md) [b](<b c.md>) [c]( c.md ) [d](d.md 'title')")).toEqual(["a.md", "b c.md", "c.md", "d.md"]);
  });

  it("reads balanced parentheses and escaped punctuation, keeping a Windows separator", () => {
    expect(destinations("[a](out/a(b).md) [b](a\\)b.md) [c](C:\\out\\page.html)")).toEqual(["out/a(b).md", "a)b.md", "C:\\out\\page.html"]);
  });

  it("does not read a title as part of the link's text", () => {
    const [link] = markdownLinks('[x](out/a.md "a ) docs/z.md")');
    expect(link?.destination).toBe("out/a.md");
    expect(link?.end).toBe('[x](out/a.md "a ) docs/z.md")'.length);
  });

  it("lets a malformed link go without swallowing the next one", () => {
    expect(destinations("[a](not closed [b](out/b.md)")).toEqual(["out/b.md"]);
    expect(destinations("[a](<never closed [b](out/b.md)")).toEqual(["out/b.md"]);
    expect(destinations("[a](out/a.md\n) [b](b.md)")).toEqual(["b.md"]);
  });

  it("is no link without a closing parenthesis or with an unbalanced one", () => {
    expect(destinations("[a](a.md")).toEqual([]);
    expect(destinations("[a](a(b.md)")).toEqual([]);
    expect(destinations("[a](a.md x)")).toEqual([]);
    expect(destinations("[a](a(b.md )")).toEqual([]);
    expect(destinations("[a](<a<b.md>)")).toEqual([]);
  });

  it("spans the link from its `](` through its `)`", () => {
    expect(markdownLinks("see [a](a.md) then")).toEqual([{ start: 6, end: 13, destination: "a.md" }]);
  });

  // A reply is read on the server's one event loop, so a quadratic scan of a hostile reply stalls
  // every terminal. At this size a quadratic scan takes tens of seconds; a linear one, milliseconds,
  // which leaves the bound room for a loaded runner.
  const HOSTILE_REPEATS = 100_000;
  const LINEAR_BUDGET_MS = 3000;
  it.each(["](", "](<", "](a(", '](a "', "](a\\("])("scans %j repeated in linear time", (unit) => {
    const started = performance.now();
    markdownLinks(unit.repeat(HOSTILE_REPEATS));
    expect(performance.now() - started).toBeLessThan(LINEAR_BUDGET_MS);
  });
});
