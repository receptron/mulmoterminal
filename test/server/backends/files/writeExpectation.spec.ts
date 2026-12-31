// @vitest-environment node
import { describe, it, expect } from "vitest";
import { fileLockKey, meetsExpectation, sha256Hex, type StoredFile } from "../../../../server/backends/files/writeExpectation.js";

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("sha256Hex", () => {
  it("gives the published digests in lowercase hex", () => {
    expect(sha256Hex(bytesOf("abc"))).toBe(ABC_SHA256);
    expect(sha256Hex(bytesOf(""))).toBe(EMPTY_SHA256);
  });
});

describe("meetsExpectation", () => {
  const absent: StoredFile = { kind: "absent" };
  const unreadable: StoredFile = { kind: "unreadable" };
  const abc: StoredFile = { kind: "bytes", bytes: bytesOf("abc") };
  const empty: StoredFile = { kind: "bytes", bytes: bytesOf("") };

  it.each([
    ["nothing there", absent, true],
    ["a file", abc, false],
    ["an empty file", empty, false],
    ["something unreadable", unreadable, false],
  ])("absent, with %s", (_label, stored, met) => {
    expect(meetsExpectation(stored, "absent")).toBe(met);
  });

  it.each([
    ["the bytes it names", abc, ABC_SHA256, true],
    ["an empty file it names", empty, EMPTY_SHA256, true],
    ["other bytes", empty, ABC_SHA256, false],
    ["nothing there", absent, EMPTY_SHA256, false],
    ["something unreadable", unreadable, EMPTY_SHA256, false],
    ["an uppercase hash", abc, ABC_SHA256.toUpperCase(), false],
    ["no hash at all", abc, "", false],
  ])("a hash, with %s", (_label, stored, sha256, met) => {
    expect(meetsExpectation(stored, { sha256 })).toBe(met);
  });
});

describe("fileLockKey", () => {
  it("is one key for the spellings a disk may take as one file", () => {
    expect(fileLockKey("/w/Data/Caf\u00e9.json")).toBe(fileLockKey("/w/data/cafe\u0301.JSON"));
  });

  it("is another key for another file", () => {
    expect(fileLockKey("/w/a.json")).not.toBe(fileLockKey("/w/b.json"));
  });
});
