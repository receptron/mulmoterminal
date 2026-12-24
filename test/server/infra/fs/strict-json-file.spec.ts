// @vitest-environment node
// Records that must not be taken for none (#4308): what cannot be read stays where it is, and every read is refused.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { strictJsonFile } from "../../../../server/infra/fs/saved-map.js";

let dir: string;
let file: string;
const strict = () => strictJsonFile<number>(file, (saved) => Array.isArray(saved));

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "mt-strict-"));
  file = path.join(dir, "records.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("reads what it wrote, and nothing where there is no file", async () => {
  expect(await strict().read()).toBeNull();
  await strict().write([1, 2]);
  expect(await strict().read()).toEqual([1, 2]);
});

it.each(["{ torn", "", "null", '{"some":"other"}'])("refuses %j, names the file, and leaves it as it is", async (text) => {
  writeFileSync(file, text);
  await expect(strict().read()).rejects.toThrow(file);
  expect([readdirSync(dir), readFileSync(file, "utf8")]).toEqual([["records.json"], text]);
});
