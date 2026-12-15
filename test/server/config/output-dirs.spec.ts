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
const isDir = (present: string[]) => (p: string) => present.includes(p);

describe("resolveOutputDirs", () => {
  // Every config load asks the disk about each entry, synchronously; a hand-written file has no schema cap.
  it("asks the disk about the first MAX_OUTPUT_DIRS entries only", () => {
    const asked: string[] = [];
    const counting = (p: string) => {
      asked.push(p);
      return false;
    };
    expect(
      resolveOutputDirs(
        Array.from({ length: 10_000 }, (_, i) => `d${i}`),
        BASE,
        counting,
      ),
    ).toBeNull();
    expect(asked).toHaveLength(MAX_OUTPUT_DIRS);
  });

  it("resolves a relative entry against the config's directory and keeps an absolute one", () => {
    expect(resolveOutputDirs(["out", TMP], BASE, isDir([OUT, TMP]))).toEqual([OUT, TMP]);
  });

  // Unlike addDirs, where the directory is already the session's own: here "." lists its top level.
  it("keeps the directory itself", () => {
    expect(resolveOutputDirs(["."], BASE, isDir([BASE]))).toEqual([BASE]);
  });

  it("drops what is not a directory now, and what cannot be asked about", () => {
    const throwing = (p: string) => {
      if (p === TMP) throw new Error("EACCES");
      return p === OUT;
    };
    expect(resolveOutputDirs(["out", "gone", TMP], BASE, throwing)).toEqual([OUT]);
  });

  it("trims, skips blanks and non-strings, and names each folder once", () => {
    expect(resolveOutputDirs([" out ", "", "  ", 3, null, "./out", OUT], BASE, isDir([OUT]))).toEqual([OUT]);
  });

  it(`keeps at most ${MAX_OUTPUT_DIRS}`, () => {
    const names = Array.from({ length: MAX_OUTPUT_DIRS + 3 }, (_, i) => `d${i}`);
    const all = names.map((name) => path.resolve(BASE, name));
    expect(resolveOutputDirs(names, BASE, isDir(all))).toEqual(all.slice(0, MAX_OUTPUT_DIRS));
  });

  it.each([undefined, null, "out", 3, {}])("is null for %j", (input) => {
    expect(resolveOutputDirs(input, BASE, isDir([OUT]))).toBeNull();
  });

  it("is null when nothing survives", () => {
    expect(resolveOutputDirs(["gone"], BASE, isDir([]))).toBeNull();
  });
});

describe("loadDirConfig outputs", () => {
  it("reads the folders a directory's file names, as absolute paths", () => {
    const dir = makeTempDir("mt-outputs-config-");
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ outputs: ["out", "missing"] }));
    expect(loadDirConfig(dir).outputs).toEqual([path.join(dir, "out")]);
  });

  it("is null when the file does not name any", () => {
    const dir = makeTempDir("mt-outputs-config-none-");
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ name: "x" }));
    expect(loadDirConfig(dir).outputs).toBeNull();
  });
});
