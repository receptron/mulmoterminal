// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NotRegularFileError, readRegularFileText } from "../../../server/files/read-regular-file.js";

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

  // Named by absolute path, not found on PATH; Node has no mkfifo of its own.
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => fs.existsSync(candidate));
  it.skipIf(!mkfifo)("refuses a FIFO without waiting for a writer", async () => {
    const fifo = path.join(scratch(), "fifo.json");
    execFileSync(String(mkfifo), [fifo]);
    await expect(readRegularFileText(fifo)).rejects.toBeInstanceOf(NotRegularFileError);
  });
});
