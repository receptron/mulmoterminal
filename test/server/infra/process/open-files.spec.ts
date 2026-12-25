// @vitest-environment node
import { describe, it, expect } from "vitest";
import { closeSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnCapture } from "../../../../server/infra/process/spawnCapture.js";
import { parseLsofWritableNames, parseLsofWriters, writersOf } from "../../../../server/infra/process/open-files.js";

describe("parseLsofWritableNames", () => {
  // `lsof -F an` as printed for two pids (macOS): a `p` line per process, then per descriptor `f`,
  // `a` (access) and `n` (name). cwd and txt entries carry a blank access.
  const stdout = [
    "p58107",
    "fcwd",
    "a ",
    "n/private/tmp/work",
    "p58109",
    "f19",
    "au",
    "n/private/tmp/home/state_5.sqlite",
    "f23",
    "aw",
    "n/a b/rollout.jsonl",
    "f24",
    "ar",
    "n/tmp/read-only.jsonl",
    "",
  ].join("\n");

  it("keeps the names held for writing or read-write, and drops read-only and cwd/txt", () => {
    expect(parseLsofWritableNames(stdout)).toEqual(["/private/tmp/home/state_5.sqlite", "/a b/rollout.jsonl"]);
  });

  it("does not carry one descriptor's access over to the next", () => {
    expect(parseLsofWritableNames(["p1", "f3", "aw", "n/w.jsonl", "f4", "n/no-access.jsonl"].join("\n"))).toEqual(["/w.jsonl"]);
  });

  it("returns nothing for empty or name-less output", () => {
    expect(parseLsofWritableNames("")).toEqual([]);
    expect(parseLsofWritableNames("p1\nf0\naw\nn\n")).toEqual([]);
  });
});

describe("parseLsofWriters", () => {
  // `lsof -F pa <file>`: a `p` line per process, then `f` and `a` per descriptor on that file.
  it("keeps the processes that write it, each once, and drops the ones that only read it", () => {
    expect(parseLsofWriters(["p10", "f3", "ar", "p11", "f4", "aw", "f5", "au", "p12", "f6", "au", ""].join("\n"))).toEqual([11, 12]);
  });

  it("returns nothing for output that names no process", () => {
    expect(parseLsofWriters("")).toEqual([]);
    expect(parseLsofWriters("f3\naw\n")).toEqual([]);
    expect(parseLsofWriters("px\nf3\naw\n")).toEqual([]);
  });
});

const hasLsof = process.platform !== "win32" && spawnCapture("lsof", ["-v"]).status === 0;

describe.skipIf(!hasLsof)("writersOf with a real lsof", () => {
  it("names the process that has the file open for writing, and nobody once it is closed", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mt-writers-"));
    const file = path.join(dir, "rollout a.jsonl");
    const fd = openSync(file, "w");
    try {
      expect(await writersOf(file)).toEqual([process.pid]);
    } finally {
      closeSync(fd);
    }
    expect(await writersOf(file)).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});
