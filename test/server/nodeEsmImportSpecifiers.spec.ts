// @vitest-environment node
// Every relative import under server/ and common/ names a file plain Node ESM can open.
//
// tsx resolves `./foo` to `./foo.ts`, so an extensionless import works today and nothing fails.
// Once the server is compiled to JS and run without tsx (#3677), the same line is a
// ERR_MODULE_NOT_FOUND at startup. Specs are excluded: they are never compiled or shipped.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extensionlessRelativeImports } from "../helpers/extensionlessImports.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHIPPED_ROOTS = ["server", "common"];

const shippedSourcesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : shippedSourcesUnder(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".spec.ts") && !entry.name.endsWith(".d.ts") ? [full] : [];
  });

describe("extensionlessRelativeImports", () => {
  it("accepts specifiers Node resolves by name", () => {
    const source = [
      'import { a } from "./a.js";',
      'import b from "../b.mjs";',
      'import c from "./c.cjs";',
      'import pkg from "../../package.json" with { type: "json" };',
      'export { d } from "./d.js";',
      'const e = await import("./e.js");',
    ].join("\n");
    expect(extensionlessRelativeImports(source)).toEqual([]);
  });

  it("ignores bare package and node: specifiers", () => {
    expect(extensionlessRelativeImports('import express from "express";\nimport fs from "node:fs";\nimport x from "@scope/pkg/sub";')).toEqual([]);
  });

  it("reports extensionless relative specifiers in every import form", () => {
    const source = [
      'import { a } from "./a";',
      'import type { B } from "../b";',
      'export { c } from "./dir/c";',
      'export * from "./d";',
      'const e = await import("./e");',
      'import "./side-effect";',
    ].join("\n");
    expect(extensionlessRelativeImports(source)).toEqual(["./a", "../b", "./dir/c", "./d", "./e", "./side-effect"]);
  });

  it("reports a .ts specifier, which has no file beside it once compiled", () => {
    expect(extensionlessRelativeImports('import { a } from "./a.ts";')).toEqual(["./a.ts"]);
  });

  it("does not treat a dotted basename as an extension", () => {
    expect(extensionlessRelativeImports('import { a } from "./config.schema";')).toEqual(["./config.schema"]);
  });

  it("returns nothing for empty or import-free source", () => {
    expect(extensionlessRelativeImports("")).toEqual([]);
    expect(extensionlessRelativeImports("export const x = 1;")).toEqual([]);
  });
});

describe("shipped server and common sources", () => {
  const sources = SHIPPED_ROOTS.flatMap((root) => shippedSourcesUnder(path.join(ROOT, root)));

  it("has sources to check", () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it("use only relative specifiers plain Node ESM can resolve", () => {
    const offenders = sources.flatMap((file) =>
      extensionlessRelativeImports(readFileSync(file, "utf8")).map((specifier) => `${path.relative(ROOT, file)}: ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });
});
