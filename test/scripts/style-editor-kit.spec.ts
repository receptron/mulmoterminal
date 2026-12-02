// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripCssComments } from "../helpers/cssSource";

// jsdom applies no stylesheet, so what the kit's rules say is read from the file.
const kit = stripCssComments(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "plugins", "editorKit", "kit.css"), "utf8"));

/** The declarations of the first rule for exactly `selector` after `from` in the file. */
function rule(selector: string, from = 0): string {
  const at = kit.indexOf(`${selector} {`, from);
  if (at === -1) throw new Error(`no rule for ${selector}`);
  return kit.slice(kit.indexOf("{", at) + 1, kit.indexOf("}", at));
}

describe("editorKit", () => {
  // The kit reaches a card only through the plugin's own stylesheet, compiled for its shadow root.
  it.each(["retouchPhoto", "drawVector", "composeLayers", "editVideo", "animateVector"])(
    "is imported by %s's stylesheet, and scanned for its classes",
    (plugin) => {
      const sheet = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "plugins", plugin, "style.css"), "utf8");
      expect(sheet).toMatch(/@import\s+"\.\.\/editorKit\/kit\.css";/);
      expect(sheet).toMatch(/@source\s+"\.\.\/editorKit";/);
    },
  );

  it("draws in the theme's own colours, with the default theme's as the fallback", () => {
    const root = rule(".ek-root");
    ["--bg-panel", "--text", "--accent", "--border"].forEach((variable) => expect(root).toContain(`var(${variable},`));
  });

  it("keeps the picture stuck to the top while the panel is stacked under it, and beside it once the card is wide", () => {
    expect(rule(".ek-stage")).toMatch(/position:\s*sticky;[\s\S]*top:\s*0;/);
    const wide = kit.indexOf("@container (min-width:");
    expect(wide).toBeGreaterThan(-1);
    expect(rule(".ek-body", wide)).toMatch(/flex-direction:\s*row/);
    expect(rule(".ek-stage", wide)).toMatch(/position:\s*static/);
  });

  it("hides the words of an icon button from sight, not from a screen reader", () => {
    const sr = rule(".ek-sr");
    expect(sr).toMatch(/position:\s*absolute/);
    expect(sr).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });
});
