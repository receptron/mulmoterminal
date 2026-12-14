// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import { isNpmName, npmPageUrlOf, packageJsonDirs, publishableNameOf, registryUrlOf } from "../../../server/npm/npm-package-name.js";

describe("isNpmName", () => {
  it.each(["mulmoterminal", "@mulmocast/deck", "a", "a.b_c-d~e", "@s/_p", "@s/-p", "x".repeat(214)])("accepts %s", (name) => {
    expect(isNpmName(name)).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["uppercase", "Mulmo"],
    ["leading dot", ".hidden"],
    ["leading underscore", "_private"],
    ["space", "a b"],
    ["two slashes", "@a/b/c"],
    ["scope without a name", "@scope/"],
    ["slash without a scope", "a/b"],
    ["too long", "x".repeat(215)],
    ["path traversal", "../etc"],
    ["a reserved name", "node_modules"],
    ["a dot as the scoped part", "@s/.."],
  ])("refuses %s", (_label, name) => {
    expect(isNpmName(name)).toBe(false);
  });

  it.each([null, undefined, 1, {}, ["a"]])("refuses a non-string %s", (value) => {
    expect(isNpmName(value)).toBe(false);
  });
});

describe("publishableNameOf", () => {
  it("answers the name of a public package", () => {
    expect(publishableNameOf({ name: "@s/p", version: "1.0.0" })).toBe("@s/p");
  });

  it("answers null for a private package, however it is named", () => {
    expect(publishableNameOf({ name: "p", private: true })).toBeNull();
  });

  it.each(["true", "false", 1])("reads any truthy private flag (%s) as private, as npm publish does", (flag) => {
    expect(publishableNameOf({ name: "p", private: flag })).toBeNull();
  });

  it.each([false, 0, ""])("reads a falsy private flag (%s) as public", (flag) => {
    expect(publishableNameOf({ name: "p", private: flag })).toBe("p");
  });

  it.each([
    ["no name", {}],
    ["an invalid name", { name: "Not Valid" }],
    ["a non-object", "p"],
    ["null", null],
    ["an array", [{ name: "p" }]],
  ])("answers null for %s", (_label, pkg) => {
    expect(publishableNameOf(pkg)).toBeNull();
  });
});

describe("packageJsonDirs", () => {
  const root = path.resolve("/work/repo");
  const sub = path.join(root, "packages", "a");

  it("climbs to the repository root, nearest first", () => {
    expect(packageJsonDirs(sub, (dir) => dir === root)).toEqual([sub, path.join(root, "packages"), root]);
  });

  it("stops at the directory itself when it is the root", () => {
    expect(packageJsonDirs(root, (dir) => dir === root)).toEqual([root]);
  });

  it("reads only the directory itself outside any repository", () => {
    expect(packageJsonDirs(sub, () => false)).toEqual([sub]);
  });
});

describe("URLs", () => {
  it("escapes a scope's slash for the registry, and keeps it on the page", () => {
    expect(registryUrlOf("@s/p")).toBe("https://registry.npmjs.org/@s%2fp/latest");
    expect(npmPageUrlOf("@s/p")).toBe("https://www.npmjs.com/package/@s/p");
    expect(registryUrlOf("p")).toBe("https://registry.npmjs.org/p/latest");
  });
});
