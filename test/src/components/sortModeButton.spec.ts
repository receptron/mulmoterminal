import { describe, it, expect } from "vitest";
import { SORT_MODES, sortModeButton, sortModeIcon, sortModeLabel, sortModeOptions } from "../../../src/components/sortModeButton";
import { sanitizeGridOrders } from "../../../common/gridOrder";
import type { SortMode } from "../../../src/components/gridTabs";

const EVERY_MODE: SortMode[] = ["auto", "manual", "priority"];

describe("SORT_MODES", () => {
  // The menu is the ONLY way to reach "priority", so a mode missing from the list would strand it.
  it("lists every mode exactly once", () => {
    expect([...SORT_MODES].sort()).toEqual([...EVERY_MODE].sort());
  });
});

describe("sortModeButton", () => {
  it("gives each mode its own icon, the same one the menu shows", () => {
    const icons = EVERY_MODE.map((mode) => sortModeButton(mode).icon);
    expect(new Set(icons).size).toBe(EVERY_MODE.length);
    EVERY_MODE.forEach((mode) => expect(sortModeButton(mode).icon).toBe(sortModeIcon(mode)));
  });

  it("orders by hand under reorder, leaving swap_horiz to the talk menu's exchange", () => {
    expect(sortModeButton("manual").icon).toBe("reorder");
  });

  it("highlights only the automatic orderings, not the hand-arranged one", () => {
    expect(sortModeButton("manual").active).toBe(false);
    expect(sortModeButton("auto").active).toBe(true);
    expect(sortModeButton("priority").active).toBe(true);
  });
});

describe("user orders in the menu", () => {
  const orders = sanitizeGridOrders([{ id: "mine", label: "Mine", keys: [{ by: "priority" }] }]);
  const builtIn = (mode: string) => `[${mode}]`;

  it("lists them after the built-in modes", () => {
    expect(sortModeOptions(orders, "manual")).toEqual([...SORT_MODES, "custom:mine"]);
  });

  it("keeps a chosen order the config no longer has, so the menu still shows what is chosen", () => {
    expect(sortModeOptions(orders, "custom:gone")).toEqual([...SORT_MODES, "custom:mine", "custom:gone"]);
  });

  it("names a built-in mode in the UI language and a user order by its label, or its id once gone", () => {
    expect(sortModeLabel("auto", orders, builtIn)).toBe("[auto]");
    expect(sortModeLabel("custom:mine", orders, builtIn)).toBe("Mine");
    expect(sortModeLabel("custom:gone", orders, builtIn)).toBe("gone");
  });

  it("gives a user order an icon and highlights it as automatic", () => {
    expect(sortModeButton("custom:mine")).toEqual({ icon: sortModeIcon("custom:mine"), active: true });
    expect(EVERY_MODE.map(sortModeIcon)).not.toContain(sortModeIcon("custom:mine"));
  });
});
