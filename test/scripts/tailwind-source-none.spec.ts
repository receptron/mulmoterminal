// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripCssComments } from "../helpers/cssSource";

// A stylesheet compiled for ONE package's shadow root names that package's files with `@source`.
// In Tailwind v4 `@source` only ADDS a directory: automatic detection still scans the whole app,
// so without `source(none)` the stylesheet also carries every utility MulmoTerminal itself uses.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCANNED_DIRS = ["src", "plugins"];

function stylesheets(dir: string): string[] {
  return readdirSync(path.join(repoRoot, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css") && !file.split(path.sep).includes("node_modules"))
    .map((file) => path.join(dir, file));
}

const TAILWIND_IMPORT = /@import\s+(["'])tailwindcss\1([^;]*);/;

const scoped = SCANNED_DIRS.flatMap(stylesheets)
  .map((file) => ({ file, css: stripCssComments(readFileSync(path.join(repoRoot, file), "utf8")) }))
  .filter(({ css }) => TAILWIND_IMPORT.test(css) && /@source\s+["']/.test(css));

describe("stylesheets scoped to named sources", () => {
  it("finds the plugin card stylesheets, so the check below is not vacuous", () => {
    expect(scoped.map(({ file }) => file)).toContain(path.join("src", "plugin-tailwind.css"));
  });

  it.each(scoped.map(({ file, css }) => [file, css]))("%s turns automatic detection off", (_file, css) => {
    expect(TAILWIND_IMPORT.exec(css)?.[2]).toMatch(/\bsource\(none\)/);
  });
});
