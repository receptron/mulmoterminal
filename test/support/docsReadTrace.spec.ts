// @vitest-environment node
import fs, { globSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { readFile as readFilePromise, readdir as readdirPromise } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installDocsReadTrace, recordedDocsReads, REPO_ROOT, resetDocsReads } from "./docsReadTrace";

// The global setup file has already installed the trace; installing again must be a no-op.
installDocsReadTrace();

const readme = path.join(REPO_ROOT, "README.md");

// Every test reads a docs-scope file on purpose; clearing afterwards keeps this spec off the list.
beforeEach(resetDocsReads);
afterEach(resetDocsReads);

describe("the docs read trace records", () => {
  it.each<[string, () => unknown]>([
    ["a named readFileSync import", () => readFileSync(readme, "utf8")],
    ["a named node:fs/promises import", () => readFilePromise(readme, "utf8")],
    ["a namespace readdir under docs", () => readdirPromise(path.join(REPO_ROOT, "docs", "guide"))],
    ["a glob pattern", () => globSync("docs/guide/en/index.md", { cwd: REPO_ROOT })],
    ["realpathSync", () => realpathSync(readme)],
    ["realpathSync.native", () => fs.realpathSync.native(readme)],
    ["a file: URL", () => fs.existsSync(pathToFileURL(readme))],
    ["promisify(fs.exists), which calls its promisify.custom", () => promisify(fs.exists)(readme)],
  ])("%s", async (_label, read) => {
    await read();
    expect(recordedDocsReads().length).toBeGreaterThan(0);
  });

  it("records the destination of a two-path call", () => {
    expect(() => fs.renameSync(path.join(REPO_ROOT, "no-such-source"), path.join(REPO_ROOT, "plans", "no-such-target.md"))).toThrow();
    expect(recordedDocsReads()).toEqual(["plans/no-such-target.md"]);
  });

  it("nothing for written contents that look like a docs path", () => {
    const target = path.join(mkdtempSync(path.join(tmpdir(), "docs-trace-")), "out.txt");
    fs.writeFileSync(target, "docs/guide/en/index.md");
    expect(recordedDocsReads()).toEqual([]);
    fs.rmSync(path.dirname(target), { recursive: true });
  });

  it("nothing for a read outside the docs scope", () => {
    readFileSync(path.join(REPO_ROOT, "package.json"), "utf8");
    expect(recordedDocsReads()).toEqual([]);
  });
});

describe("wrapping leaves fs behaving the same", () => {
  it("keeps promisify(fs.exists) resolving to a boolean", async () => {
    await expect(promisify(fs.exists)(readme)).resolves.toBe(true);
  });
  it.each(["readFileSync", "readFile", "exists"] as const)("keeps the name and arity of fs.%s", (name) => {
    expect(fs[name].name).toBe(name);
    expect(fs[name].length).toBeGreaterThan(0);
  });
  it("keeps the classes constructible and instanceof working", () => {
    const stream = fs.createReadStream(readme);
    expect(stream).toBeInstanceOf(fs.ReadStream);
    stream.destroy();
  });
});
