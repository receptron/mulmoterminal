// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  InvalidUtf8Error,
  NotRegularFileError,
  isMissingFileError,
  readRegularFileText,
  readRegularFileTextSync,
} from "../../../server/files/read-regular-file.js";

// {"label":"<0xE9>"}: a Latin-1 byte inside a JSON string, valid JSON once decoded with a replacement.
const INVALID_UTF8 = Buffer.from("7b226c6162656c223a22e9227d", "hex");
const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const scratch = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "regular-file-"));
  made.push(dir);
  return dir;
};

describe("readRegularFileText", () => {
  it("reads a regular file, and one reached through a link", async () => {
    const dir = scratch();
    const file = path.join(dir, "a.json");
    fs.writeFileSync(file, '{"a":1}');
    fs.symlinkSync(file, path.join(dir, "link.json"));
    await expect(readRegularFileText(file)).resolves.toBe('{"a":1}');
    await expect(readRegularFileText(path.join(dir, "link.json"))).resolves.toBe('{"a":1}');
  });

  it("throws what the open throws for a missing file", async () => {
    await expect(readRegularFileText(path.join(scratch(), "missing.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses a directory", async () => {
    await expect(readRegularFileText(scratch())).rejects.toBeInstanceOf(NotRegularFileError);
  });

  it("refuses bytes that are not UTF-8 rather than decode them to U+FFFD", async () => {
    const file = path.join(scratch(), "bad.json");
    fs.writeFileSync(file, INVALID_UTF8);
    await expect(readRegularFileText(file)).rejects.toBeInstanceOf(InvalidUtf8Error);
  });

  // Named by absolute path, not found on PATH; Node has no mkfifo of its own.
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));
  it.skipIf(!mkfifo)("refuses a FIFO without waiting for a writer", async () => {
    const fifo = path.join(scratch(), "fifo.json");
    execFileSync(String(mkfifo), [fifo]);
    await expect(readRegularFileText(fifo)).rejects.toBeInstanceOf(NotRegularFileError);
  });
});

describe("readRegularFileTextSync", () => {
  it("reads a regular file, and one reached through a link", () => {
    const dir = scratch();
    const file = path.join(dir, "a.json");
    fs.writeFileSync(file, '{"a":1}');
    fs.symlinkSync(file, path.join(dir, "link.json"));
    expect(readRegularFileTextSync(file)).toBe('{"a":1}');
    expect(readRegularFileTextSync(path.join(dir, "link.json"))).toBe('{"a":1}');
  });

  it("throws what the open throws for a missing file", () => {
    expect(() => readRegularFileTextSync(path.join(scratch(), "missing.json"))).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  it("refuses a directory", () => {
    expect(() => readRegularFileTextSync(scratch())).toThrow(NotRegularFileError);
  });

  it("refuses bytes that are not UTF-8 rather than decode them to U+FFFD", () => {
    const file = path.join(scratch(), "bad.json");
    fs.writeFileSync(file, INVALID_UTF8);
    expect(() => readRegularFileTextSync(file)).toThrow(InvalidUtf8Error);
  });

  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));
  it.skipIf(!mkfifo)("refuses a FIFO without waiting for a writer", () => {
    const fifo = path.join(scratch(), "fifo.json");
    execFileSync(String(mkfifo), [fifo]);
    expect(() => readRegularFileTextSync(fifo)).toThrow(NotRegularFileError);
  });
});

describe("isMissingFileError", () => {
  it("is true for a missing file or a missing directory on the way", () => {
    expect(isMissingFileError({ code: "ENOENT" })).toBe(true);
    expect(() => readRegularFileTextSync(path.join(scratch(), "no-dir", "x.json"))).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  // A file where a directory should be is a broken setup, and must not read as "nothing there".
  it("is false for ENOTDIR", () => {
    expect(isMissingFileError({ code: "ENOTDIR" })).toBe(false);
  });

  // Windows answers ENOENT here instead; the registration lookup handles that itself.
  it.skipIf(process.platform === "win32")("sees ENOTDIR when a file sits where a directory should be", () => {
    const file = path.join(scratch(), "plain");
    fs.writeFileSync(file, "");
    expect(() => readRegularFileTextSync(path.join(file, "x.json"))).toThrow(expect.objectContaining({ code: "ENOTDIR" }));
  });

  it("is false for anything else", () => {
    expect(isMissingFileError({ code: "EACCES" })).toBe(false);
    expect(isMissingFileError(new NotRegularFileError("x"))).toBe(false);
    expect(isMissingFileError(new SyntaxError("x"))).toBe(false);
    expect(isMissingFileError(null)).toBe(false);
    expect(isMissingFileError("ENOENT")).toBe(false);
  });
});
