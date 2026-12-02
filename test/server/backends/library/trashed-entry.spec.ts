// @vitest-environment node
// Recognising the Trash entry a memory delete made, when dev + ino can be reused (#3764).
import { describe, it, expect } from "vitest";
import { isTrashedEntry, type TrashedEntry } from "../../../../server/backends/library/trashed-entry";

const RECORDED: TrashedEntry = { dev: 1n, ino: 42n, version: "v-alpha" };

describe("isTrashedEntry", () => {
  it("is the entry when the identity and the text's version both match", () => {
    expect(isTrashedEntry(RECORDED, { dev: 1n, ino: 42n }, "v-alpha")).toBe(true);
  });
  it("is not the entry when a new file reuses the dev + ino with other text", () => {
    expect(isTrashedEntry(RECORDED, { dev: 1n, ino: 42n }, "v-other")).toBe(false);
  });
  it("is not the entry when the text matches but the file is another", () => {
    expect(isTrashedEntry(RECORDED, { dev: 1n, ino: 43n }, "v-alpha")).toBe(false);
    expect(isTrashedEntry(RECORDED, { dev: 2n, ino: 42n }, "v-alpha")).toBe(false);
  });
  it("is not the entry when nothing is there or its text cannot be read faithfully", () => {
    expect(isTrashedEntry(RECORDED, null, "v-alpha")).toBe(false);
    expect(isTrashedEntry(RECORDED, { dev: 1n, ino: 42n }, null)).toBe(false);
    expect(isTrashedEntry(RECORDED, null, null)).toBe(false);
  });
  it("compares ids above 2^53 exactly", () => {
    const big: TrashedEntry = { dev: 1n, ino: 2n ** 60n + 1n, version: "v" };
    expect(isTrashedEntry(big, { dev: 1n, ino: 2n ** 60n + 1n }, "v")).toBe(true);
    expect(isTrashedEntry(big, { dev: 1n, ino: 2n ** 60n }, "v")).toBe(false);
  });
  it("does not take an empty recorded version to match an unreadable file", () => {
    expect(isTrashedEntry({ ...RECORDED, version: "" }, { dev: 1n, ino: 42n }, null)).toBe(false);
  });
});
