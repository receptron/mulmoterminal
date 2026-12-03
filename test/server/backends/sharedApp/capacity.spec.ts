// @vitest-environment node
//
// The seat counter's decisions, both directions: the rules refuse every create in a `capacity`
// collection that does not step `apps/{aid}/counters/{cid}` by one, so a wrong answer here is
// either a refusal the host failed to name or a write the host should never have sent.
import { describe, it, expect } from "vitest";
import { CAPACITY_FULL, NO_COUNTER, capacityIn, itemsTarget, nextSeat } from "../../../../server/backends/sharedApp/capacity.js";

describe("capacityIn", () => {
  it("reads a positive whole ceiling off the app document", () => {
    expect(capacityIn({ collections: { seats: { capacity: 30 } } }, "seats")).toBe(30);
  });

  it("calls a collection without one uncounted", () => {
    expect(capacityIn({ collections: { seats: { submitOnly: true } } }, "seats")).toBe("absent");
    expect(capacityIn({ collections: {} }, "seats")).toBe("absent");
    expect(capacityIn({}, "seats")).toBe("absent");
    expect(capacityIn(null, "seats")).toBe("absent");
  });

  it("does not read an Object.prototype member as a collection", () => {
    expect(capacityIn({ collections: {} }, "toString")).toBe("absent");
  });

  it("calls a declared ceiling the rules cannot use malformed, not absent", () => {
    // `capacity is int` fails on each of these, so the rules refuse every create: reading one as
    // "uncounted" would send plain creates into a collection that takes none.
    [0, -1, 1.5, "30", null, Number.NaN].forEach((capacity) => {
      expect(capacityIn({ collections: { seats: { capacity } } }, "seats")).toBe("malformed");
    });
  });
});

describe("nextSeat", () => {
  it("steps the count by one and names the row", () => {
    expect(nextSeat({ count: 0 }, 2, "r1")).toEqual({ count: 1, last: "r1" });
    expect(nextSeat({ count: 1, last: "r0" }, 2, "r1")).toEqual({ count: 2, last: "r1" });
  });

  it("refuses at the ceiling and past it", () => {
    expect(nextSeat({ count: 2 }, 2, "r1")).toBe(CAPACITY_FULL);
    expect(nextSeat({ count: 3 }, 2, "r1")).toBe(CAPACITY_FULL);
  });

  it("names a missing or malformed counter rather than counting from it", () => {
    [null, undefined, {}, { count: -1 }, { count: 0.5 }, { count: "0" }].forEach((counter) => {
      expect(nextSeat(counter, 2, "r1")).toBe(NO_COUNTER);
    });
  });
});

describe("itemsTarget", () => {
  it("finds the app and collection of a records path", () => {
    expect(itemsTarget("apps/a1/collections/seats/items")).toEqual({ aid: "a1", cid: "seats" });
  });

  it("leaves every other path alone", () => {
    [
      "apps/a1/collections",
      "apps/a1/counters",
      "apps/a1/collections/seats",
      "apps/a1/config/public/items",
      "apps//collections/seats/items",
      "x/a1/collections/seats/items",
      "apps/a1/collections/seats/items/extra",
    ].forEach((path) => {
      expect(itemsTarget(path)).toBeNull();
    });
  });
});
