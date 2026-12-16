import { describe, it, expect } from "vitest";
import { createLastKnown, forgetLastKnown } from "../../../src/composables/lastKnown";

describe("createLastKnown", () => {
  it("answers undefined for a key never set, and a stored null as null", () => {
    const store = createLastKnown<string | null>();
    expect(store.get("a")).toBeUndefined();
    store.set("a", null);
    expect(store.get("a")).toBeNull();
  });

  it("keeps the latest value per key", () => {
    const store = createLastKnown<number>();
    [1, 2].forEach((value) => store.set("a", value));
    expect(store.get("a")).toBe(2);
  });

  it("drops the least recently set key past its bound", () => {
    const store = createLastKnown<number>(2);
    const writes: [string, number][] = [
      ["a", 1],
      ["b", 2],
      ["a", 3],
      ["c", 4],
    ];
    writes.forEach(([key, value]) => store.set(key, value));
    expect([store.get("a"), store.get("b"), store.get("c")]).toEqual([3, undefined, 4]);
  });

  it("holds at most its bound however many keys arrive", () => {
    const store = createLastKnown<number>(3);
    const keys = Array.from({ length: 50 }, (_, i) => `k${i}`);
    keys.forEach((key, i) => store.set(key, i));
    expect(keys.filter((key) => store.get(key) !== undefined)).toEqual(["k47", "k48", "k49"]);
  });

  it("forgets every store at once", () => {
    const first = createLastKnown<number>();
    const second = createLastKnown<string>();
    first.set("a", 1);
    second.set("a", "x");
    forgetLastKnown();
    expect([first.get("a"), second.get("a")]).toEqual([undefined, undefined]);
  });

  it("drops what a request started before a reset writes after it", () => {
    const store = createLastKnown<number>();
    const before = store.setterFor("a");
    forgetLastKnown();
    before(1);
    expect(store.get("a")).toBeUndefined();
    store.setterFor("a")(2);
    expect(store.get("a")).toBe(2);
  });
});
