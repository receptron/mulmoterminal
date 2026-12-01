import { describe, it, expect } from "vitest";
import {
  BUILT_IN_ORDER_KEYS,
  GRID_ORDERS_MAX,
  GRID_ORDER_LABEL_MAX,
  customOrderMode,
  customOrderOf,
  isGridOrderMode,
  orderKeysOf,
  sanitizeGridOrders,
} from "../../common/gridOrder.js";

const ORDER = { id: "working-first", label: "Working first", keys: [{ by: "status", rank: [["working"], ["blocked", "done"]] }, { by: "statusChangedAt" }] };

describe("sanitizeGridOrders", () => {
  it("keeps a well-formed order, defaulting statusChangedAt to newest first", () => {
    expect(sanitizeGridOrders([ORDER])).toEqual([{ ...ORDER, keys: [ORDER.keys[0], { by: "statusChangedAt", newest: true }] }]);
  });

  it("drops a bad entry on its own and keeps the rest", () => {
    const bad = [
      { ...ORDER, id: "Bad Id" },
      { ...ORDER, id: "" },
      { ...ORDER, label: "   " },
      { ...ORDER, keys: [] },
      { ...ORDER, keys: [{ by: "statsu" }] },
      { ...ORDER, keys: [{ by: "status", rank: [["wroking"]] }] },
      { ...ORDER, keys: [{ by: "statusChangedAt", newest: "yes" }] },
      { ...ORDER, keys: Array.from({ length: 9 }, () => ({ by: "priority" })) },
      "working-first",
      null,
    ];
    expect(sanitizeGridOrders([...bad, { ...ORDER, id: "ok" }]).map((order) => order.id)).toEqual(["ok"]);
  });

  it("answers no orders for anything that is not a list", () => {
    [undefined, null, {}, "x", 3].forEach((input) => expect(sanitizeGridOrders(input)).toEqual([]));
  });

  it("keeps the first of a repeated id", () => {
    expect(sanitizeGridOrders([ORDER, { ...ORDER, label: "Second" }]).map((order) => order.label)).toEqual(["Working first"]);
  });

  it("trims the label and cuts it to the limit", () => {
    expect(sanitizeGridOrders([{ ...ORDER, label: `  ${"x".repeat(GRID_ORDER_LABEL_MAX + 5)}  ` }])[0]?.label).toBe("x".repeat(GRID_ORDER_LABEL_MAX));
  });

  it("keeps at most GRID_ORDERS_MAX orders", () => {
    const many = Array.from({ length: GRID_ORDERS_MAX + 3 }, (_, i) => ({ ...ORDER, id: `o${i}` }));
    expect(sanitizeGridOrders(many)).toHaveLength(GRID_ORDERS_MAX);
  });
});

describe("grid order modes", () => {
  const orders = sanitizeGridOrders([ORDER]);

  it("recognises the built-in modes and a user order's id, and nothing else", () => {
    ["manual", "auto", "priority", "custom:working-first", "custom:a_b-1"].forEach((mode) => expect(isGridOrderMode(mode)).toBe(true));
    ["", "bogus", "custom:", "custom:Bad", "custom:a b", "Custom:x", 3, null].forEach((mode) => expect(isGridOrderMode(mode)).toBe(false));
  });

  it("takes a built-in mode's keys from the built-in table", () => {
    expect(orderKeysOf("auto", orders)).toBe(BUILT_IN_ORDER_KEYS.auto);
    expect(orderKeysOf("manual", orders)).toEqual([]);
  });

  it("takes a user order's keys from the config", () => {
    expect(orderKeysOf(customOrderMode("working-first"), orders)).toBe(orders[0]?.keys);
    expect(customOrderOf(customOrderMode("working-first"), orders)?.label).toBe("Working first");
  });

  it("orders by hand when the config no longer has the chosen order", () => {
    expect(orderKeysOf(customOrderMode("gone"), orders)).toEqual([]);
    expect(customOrderOf(customOrderMode("gone"), orders)).toBeUndefined();
    expect(customOrderOf("auto", orders)).toBeUndefined();
  });
});
