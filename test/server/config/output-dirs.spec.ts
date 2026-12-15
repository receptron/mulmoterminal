// @vitest-environment node
// `outputs` (#4052): the folders the header's Outputs menu lists, resolved like `addDirs` except that
// the directory itself is kept.
import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveOutputDirs, MAX_OUTPUT_DIRS } from "../../../server/config/config-schema";
import { loadDirConfig } from "../../../server/config/dir/dir-config";
import { makeTempDir } from "../../support/tempDir";

const BASE = path.resolve("/repo");
const OUT = path.resolve(BASE, "out");
const TMP = path.resolve("/tmp/mulmo");
describe("resolveOutputDirs", () => {
  it("resolves a relative entry against the config's directory and keeps an absolute one", () => {
    expect(resolveOutputDirs(["out", TMP], BASE)).toEqual([OUT, TMP]);
  });

  // Unlike addDirs, where the directory is already the session's own: here "." lists its top level.
  it("keeps the directory itself", () => {
    expect(resolveOutputDirs(["."], BASE)).toEqual([BASE]);
  });

  it("trims, skips blanks and non-strings, and names each folder once", () => {
    expect(resolveOutputDirs([" out ", "", "  ", 3, null, "./out", OUT], BASE)).toEqual([OUT]);
  });

  // A hand-written file has no schema cap.
  it(`counts only the first ${MAX_OUTPUT_DIRS} entries`, () => {
    const names = Array.from({ length: 10_000 }, (_, i) => `d${i}`);
    expect(resolveOutputDirs(names, BASE)).toEqual(names.slice(0, MAX_OUTPUT_DIRS).map((name) => path.resolve(BASE, name)));
    expect(resolveOutputDirs(["", ...names], BASE)).toHaveLength(MAX_OUTPUT_DIRS - 1);
  });

  it.each([undefined, null, "out", 3, {}, [], ["", "  "]])("is null for %j", (input) => {
    expect(resolveOutputDirs(input, BASE)).toBeNull();
  });
});

describe("loadDirConfig outputs", () => {
  it("reads the folders a directory's file names, as absolute paths", () => {
    const dir = makeTempDir("mt-outputs-config-");
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ outputs: ["out", "missing"] }));
    expect(loadDirConfig(dir).outputs).toEqual([path.join(dir, "out"), path.join(dir, "missing")]);
  });

  it("is null when the file does not name any", () => {
    const dir = makeTempDir("mt-outputs-config-none-");
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ name: "x" }));
    expect(loadDirConfig(dir).outputs).toBeNull();
  });
});
