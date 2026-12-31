// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isWriteConflictError, type FileOps, type WriteExpectation } from "gui-chat-protocol";
import { makeTempDir } from "../../../support/tempDir.js";
import { seededRandom } from "../../../helpers/seededRandom.js";
import { createFileOps } from "../../../../server/backends/files/fileOps.js";
import { sha256Hex } from "../../../../server/backends/files/writeExpectation.js";

const shaOf = (text: string): string => sha256Hex(new TextEncoder().encode(text));
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const SEED = 4420;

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

describe("writeIf among other operations on the same file", () => {
  const RACERS = 12;

  it("lets one of many through when all expect no file", async () => {
    const results = await Promise.all(Array.from({ length: RACERS }, (_, i) => wrote(writeIf("one.json", `${i}`, "absent"))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await ops.read("one.json")).toBe(`${results.indexOf(true)}`);
  });

  it("loses no update when everyone reads, adds one and retries on a conflict", async () => {
    await ops.write("count", "0");
    const addOne = async (): Promise<void> => {
      const text = await ops.read("count");
      if (!(await wrote(writeIf("count", `${Number(text) + 1}`, { sha256: shaOf(text) })))) await addOne();
    };
    await Promise.all(Array.from({ length: RACERS }, addOne));
    expect(await ops.read("count")).toBe(`${RACERS}`);
  });

  it("takes a link and its target as one file", async () => {
    symlinkSync(path.join(root, "real.json"), path.join(root, "alias.json"));
    const results = await Promise.all(["real.json", "alias.json"].map((rel) => wrote(writeIf(rel, rel, "absent"))));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("takes two letter cases as one file where the disk does", async () => {
    writeFileSync(path.join(root, "probe"), "");
    const oneFile = existsSync(path.join(root, "PROBE"));
    const results = await Promise.all(["d/a.json", "D/A.json"].map((rel) => wrote(writeIf(rel, rel, "absent"))));
    expect(results.filter(Boolean)).toHaveLength(oneFile ? 1 : 2);
  });

  it("runs an unlink asked for during a write after it, not under it", async () => {
    await ops.write("f.json", "old");
    await Promise.all([ops.write("f.json", "x".repeat(400_000)), ops.unlink("f.json")]);
    expect(await ops.exists("f.json")).toBe(false);
  });

  // In either order the plain operation has the last word: it comes second, or it comes first and the
  // conditional write then finds what it did not expect. The other end state means they interleaved.
  it.each<[string, (rel: string) => Promise<void>, string | null]>([
    ["write", (rel) => ops.write(rel, "theirs"), "theirs"],
    ["unlink", (rel) => ops.unlink(rel), null],
  ])("never overwrites a %s it did not see", async (_label, operation, left) => {
    const random = seededRandom(SEED);
    const ROUNDS = 60;
    const MAX_HEAD_START_MS = 4;
    const large = "x".repeat(400_000);
    const race = async (round: number): Promise<string | null> => {
      const rel = `r${round}.json`;
      await ops.write(rel, "old");
      const headStart_ms = random.below(MAX_HEAD_START_MS);
      await Promise.all([wrote(writeIf(rel, large, { sha256: shaOf("old") })), wait(headStart_ms).then(() => operation(rel))]);
      return (await ops.exists(rel)) ? (await ops.read(rel)).slice(0, 10) : null;
    };
    const ends = await Promise.all(Array.from({ length: ROUNDS }, (_, round) => race(round)));
    expect(ends).toEqual(ends.map(() => left));
  });
});
