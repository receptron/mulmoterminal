// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isStoreId } from "../../../server/office/storeId.js";

describe("isStoreId", () => {
  it.each(["3f2504e0-4f89-41d3-9a0c-0305e82c3301", "doc", "a.b", "..a", "a..", "...", " "])("takes %j as one directory name", (id) => {
    expect(isStoreId(id)).toBe(true);
  });

  it.each(["", ".", "..", "../victim", "a/b", "a\\b", "..\\victim", "/abs", "C:\\x", "a\0b"])("refuses %j", (id) => {
    expect(isStoreId(id)).toBe(false);
  });
});
