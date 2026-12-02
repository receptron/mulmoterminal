import { describe, expect, it } from "vitest";
import { cellNumberLabel, registerCellSlotNumbers } from "../../../src/composables/cellSlotNumbers";

describe("cellNumberLabel", () => {
  it("has no number to give while no grid has registered", () => {
    expect(cellNumberLabel("cell-11111111-1111-4111-8111-111111111111")).toBeNull();
  });

  it("names the cell by the number the grid gives it, and stops once the grid withdraws", () => {
    const withdraw = registerCellSlotNumbers((key) => (key === "cell-x" ? 3 : null));
    expect(cellNumberLabel("cell-x")).toBe("#3");
    expect(cellNumberLabel("single")).toBeNull();
    withdraw();
    expect(cellNumberLabel("cell-x")).toBeNull();
  });

  it("does not let an earlier grid's withdrawal take a later grid's lookup with it", () => {
    const first = registerCellSlotNumbers(() => 1);
    const second = registerCellSlotNumbers(() => 2);
    first();
    expect(cellNumberLabel("cell-x")).toBe("#2");
    second();
  });
});
