// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isWriteConflictError, type FileOps, type WriteExpectation } from "gui-chat-protocol";
import { makeTempDir } from "../../../support/tempDir.js";
import { FILE_CHANGES_QUEUE, createFileOps } from "../../../../server/backends/files/fileOps.js";
import { serializeBy } from "../../../../server/backends/sharedApp/serialize.js";

const shaOf = (text: string): string => createHash("sha256").update(text).digest("hex");

let base: string;
let root: string;
let ops: FileOps;

const writeIf = (rel: string, content: string | Uint8Array, expected: WriteExpectation): Promise<{ sha256: string }> => {
  if (!ops.writeIf) throw new Error("these ops have no writeIf");
  return ops.writeIf(rel, content, expected);
};
/** True when it wrote, false on a conflict; any other failure is the test's. */
const wrote = (attempt: Promise<unknown>): Promise<boolean> =>
  attempt.then(
    () => true,
    (error: unknown) => {
      if (isWriteConflictError(error)) return false;
      throw error;
    },
  );

beforeEach(() => {
  base = makeTempDir("mt-writeif-");
  root = path.join(base, "root");
  mkdirSync(root);
  ops = createFileOps(() => root, "test");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("writeIf", () => {
  it("creates a file expected absent, its folders too, and answers the hash of what it stored", async () => {
    expect(await writeIf("a/b/new.json", "one", "absent")).toEqual({ sha256: shaOf("one") });
    expect(readFileSync(path.join(root, "a/b/new.json"), "utf8")).toBe("one");
  });

  it("replaces the bytes its hash names, and the hash it answers serves the next write", async () => {
    const first = await writeIf("n.json", "one", "absent");
    const second = await writeIf("n.json", new Uint8Array([0, 255, 10]), first);
    expect([...(await ops.readBytes("n.json"))]).toEqual([0, 255, 10]);
    expect(await wrote(writeIf("n.json", "three", second))).toBe(true);
  });

  it.each<[string, string | null, WriteExpectation]>([
    ["the bytes are others", "stored", { sha256: shaOf("expected") }],
    ["there is no file", null, { sha256: shaOf("") }],
    ["a file stands where none was expected", "stored", "absent"],
    ["an empty file stands where none was expected", "", "absent"],
  ])("writes nothing when %s", async (_label, stored, expected) => {
    if (stored !== null) writeFileSync(path.join(root, "f.json"), stored);
    const error = await writeIf("f.json", "mine", expected).catch((e: unknown) => e);
    expect(isWriteConflictError(error)).toBe(true);
    expect(readdirSync(root)).toEqual(stored === null ? [] : ["f.json"]);
    if (stored !== null) expect(readFileSync(path.join(root, "f.json"), "utf8")).toBe(stored);
  });

  it("takes a folder in the way as a conflict", async () => {
    mkdirSync(path.join(root, "f.json"));
    expect(await wrote(writeIf("f.json", "mine", "absent"))).toBe(false);
    expect(await wrote(writeIf("f.json", "mine", { sha256: shaOf("") }))).toBe(false);
  });

  // Root reads any file, and Windows has no such mode.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("takes a file it may not read as a conflict", async () => {
    const file = path.join(root, "f.json");
    writeFileSync(file, "stored");
    chmodSync(file, 0o000);
    expect(await wrote(writeIf("f.json", "mine", "absent"))).toBe(false);
    expect(await wrote(writeIf("f.json", "mine", { sha256: shaOf("stored") }))).toBe(false);
    chmodSync(file, 0o600);
    expect(readFileSync(file, "utf8")).toBe("stored");
  });

  it("does not write through a link in the file's place, dangling or not", async () => {
    symlinkSync(path.join(root, "other.csv.gcmeta.json"), path.join(root, "sales.csv"));
    expect(await wrote(writeIf("sales.csv", "a,b", "absent"))).toBe(false);
    expect(readdirSync(root)).toEqual(["sales.csv"]);
    writeFileSync(path.join(root, "other.csv.gcmeta.json"), "{}");
    expect(await wrote(writeIf("sales.csv", "a,b", { sha256: shaOf("{}") }))).toBe(false);
    expect(await ops.read("other.csv.gcmeta.json")).toBe("{}");
  });

  it("writes under a linked folder", async () => {
    mkdirSync(path.join(root, "real"));
    symlinkSync(path.join(root, "real"), path.join(root, "alias"));
    const first = await writeIf("alias/f.json", "one", "absent");
    await writeIf("real/f.json", "two", first);
    expect(await ops.read("alias/f.json")).toBe("two");
  });

  it("stores the bytes it was handed, whatever the caller does to them meanwhile", async () => {
    const mine = new Uint8Array([1, 2, 3]);
    const pending = writeIf("b.bin", mine, "absent");
    mine.fill(9);
    await pending;
    expect([...(await ops.readBytes("b.bin"))]).toEqual([1, 2, 3]);
  });

  it("stays inside its root", async () => {
    await expect(writeIf("../out.json", "x", "absent")).rejects.toThrow(/escapes its root/);
    symlinkSync(path.join(base, "out.json"), path.join(root, "link.json"));
    await expect(writeIf("link.json", "x", "absent")).rejects.toThrow(/via symlink/);
    expect(existsSync(path.join(base, "out.json"))).toBe(false);
  });

  it("is free again after a write that failed", async () => {
    expect(await wrote(writeIf("f.json", "x", { sha256: "" }))).toBe(false);
    expect(await wrote(writeIf("f.json", "x", "absent"))).toBe(true);
  });
});

describe("changes take turns", () => {
  const RACERS = 12;

  it("lets one of many through when all expect no file", async () => {
    const results = await Promise.all(Array.from({ length: RACERS }, (_, i) => wrote(writeIf("one.json", `${i}`, "absent"))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await ops.read("one.json")).toBe(`${results.indexOf(true)}`);
  });

  it("loses no update when everyone reads, adds one and tries again on a conflict", async () => {
    await ops.write("count", "0");
    // A file replaced under a reader reads as missing; the count is never removed, so it reads again.
    const readCount = (): Promise<string> => ops.read("count").catch(() => readCount());
    const addOne = async (): Promise<void> => {
      const text = await readCount();
      if (!(await wrote(writeIf("count", `${Number(text) + 1}`, { sha256: shaOf(text) })))) await addOne();
    };
    await Promise.all(Array.from({ length: RACERS }, addOne));
    expect(await ops.read("count")).toBe(`${RACERS}`);
  });

  // One winner where the disk takes the two names as one file, two where it does not.
  it.each([
    ["letter case", "a.json", "A.json"],
    ["composed and decomposed", "caf\u00e9.json", "cafe\u0301.json"],
    ["final and medial sigma", "\u03c2.json", "\u03c3.json"],
    ["long s", "\u017f.json", "s.json"],
    ["sharp s", "\u00df.json", "ss.json"],
  ])("creates once per file under two names: %s", async (_label, first, second) => {
    writeFileSync(path.join(base, first), "");
    const files = existsSync(path.join(base, second)) ? 1 : 2;
    const results = await Promise.all([first, second].map((rel) => wrote(writeIf(rel, rel, "absent"))));
    expect(results.filter(Boolean)).toHaveLength(files);
  });

  it("holds one queue for two roots that share a folder", async () => {
    mkdirSync(path.join(root, "inner"));
    const inner = createFileOps(() => path.join(root, "inner"), "inner");
    const results = await Promise.all([
      wrote(writeIf("inner/f.json", "outer", "absent")),
      wrote(inner.writeIf?.("f.json", "inner", "absent") ?? Promise.reject(new Error("no writeIf"))),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("compares and writes one hard-linked name without touching the other", async () => {
    writeFileSync(path.join(root, "f.json"), "old");
    linkSync(path.join(root, "f.json"), path.join(root, "hard.json"));
    await writeIf("f.json", "new", { sha256: shaOf("old") });
    expect([await ops.read("f.json"), await ops.read("hard.json")]).toEqual(["new", "old"]);
  });

  // The queue is held from outside, so an operation that does not take its turn is seen to act early.
  it.each<[string, () => Promise<unknown>, string | null]>([
    ["write", () => ops.write("f.json", "new"), "new"],
    ["unlink", () => ops.unlink("f.json"), null],
    ["writeIf", () => writeIf("f.json", "new", { sha256: shaOf("old") }), "new"],
  ])("keeps a %s waiting for the change before it", async (_label, operation, after) => {
    const file = path.join(root, "f.json");
    writeFileSync(file, "old");
    const stored = (): string | null => (existsSync(file) ? readFileSync(file, "utf8") : null);
    let finishBefore = (): void => {};
    const before = serializeBy(FILE_CHANGES_QUEUE, () => new Promise<void>((resolve) => (finishBefore = resolve)));
    let done = false;
    const asked = operation().finally(() => (done = true));
    const LONGER_THAN_A_WRITE_MS = 150;
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_A_WRITE_MS));
    expect([done, stored()]).toEqual([false, "old"]);
    finishBefore();
    await Promise.all([before, asked]);
    expect(stored()).toBe(after);
  });
});
