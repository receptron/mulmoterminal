// @vitest-environment node
import { describe, it, expect } from "vitest";
import { legacyPluginDirName, planPluginDirMove, pluginDirName, type PluginDirMove } from "../../../../server/infra/tools/pluginDirName";

describe("pluginDirName", () => {
  it("is the name MulmoClaude gives the same package, so both apps open one directory", () => {
    expect(pluginDirName("@mulmoclaude/google-plugin")).toBe("%40mulmoclaude%2Fgoogle-plugin");
    expect(pluginDirName("@mulmoclaude/edgar-plugin")).toBe("%40mulmoclaude%2Fedgar-plugin");
    expect(pluginDirName("weather")).toBe("weather");
  });

  it("never yields a path separator, whatever the package name holds", () => {
    for (const pkg of ["@a/b", "a\\b", "../x", "a/../../b", "@s/p/q", "日本語", " sp ace"]) {
      const name = pluginDirName(pkg);
      expect(name, pkg).toBe(encodeURIComponent(pkg));
      expect(name, pkg).not.toMatch(/[/\\]/);
    }
  });

  it("refuses a name that would not be one directory below plugins/", () => {
    for (const pkg of ["", ".", ".."]) expect(() => pluginDirName(pkg), JSON.stringify(pkg)).toThrow(/cannot name a directory/);
  });
});

describe("legacyPluginDirName", () => {
  it("is the slug this app used before", () => {
    expect(legacyPluginDirName("@mulmoclaude/google-plugin")).toBe("_mulmoclaude_google-plugin");
    expect(legacyPluginDirName("weather")).toBe("weather");
  });
});

describe("planPluginDirMove", () => {
  const scoped = { legacyName: "_s_p", currentName: "%40s%2Fp" };
  const cases: [boolean, boolean, PluginDirMove][] = [
    [false, false, "none"],
    [false, true, "none"],
    [true, false, "move"],
    [true, true, "keep-both"],
  ];

  it.each(cases)("legacy exists=%s, current exists=%s -> %s", (legacyExists, currentExists, expected) => {
    expect(planPluginDirMove({ ...scoped, legacyExists, currentExists })).toBe(expected);
  });

  it("does nothing when the two names are the same directory", () => {
    for (const [legacyExists, currentExists] of cases) {
      expect(planPluginDirMove({ legacyName: "weather", currentName: "weather", legacyExists, currentExists })).toBe("none");
    }
  });
});
