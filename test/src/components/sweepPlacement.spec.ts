// What a sweep of waiting sessions does about keyboard focus (#4046). A cell added with
// `reveal: false` still mounts, and attaching a terminal focuses it; the sweep marks each such
// cell's terminal, before the render, to leave focus where it is on that attach.
import { describe, it, expect } from "vitest";
import { nextTick } from "vue";
import { sweepPlacement } from "../../../src/components/sweepPlacement";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { MAX_TERMINALS, type Cell, type GridState } from "../../../src/components/gridTabs";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";

const S = (n: number) => `${String(n % 10).repeat(8)}-bbbb-bbbb-bbbb-${String(n).padStart(12, "0")}`;
const cellsOf = (count: number): Cell[] => Array.from({ length: count }, (_, i) => ({ uid: i, id: `cell-${i}`, session: S(i), cwd: "/w" }));
const grid = (count = 1): GridState => ({ cells: cellsOf(count), expanded: 0, page: 0, nextUid: count, sortMode: "manual" });
const keyOfUid = (state: GridState, uid: number): string => cellSlotKey(state.cells.find((c) => c.uid === uid)?.id ?? "missing");

describe("sweepPlacement", () => {
  it("holds focus for the terminal of a cell placed unrevealed, once", () => {
    const placement = sweepPlacement();
    const state = placement.place(grid(), -1, { id: S(900), reveal: false }, "/w");
    const key = keyOfUid(state, 1);
    expect(takeAttachFocusHold(key)).toBe(true);
    expect(takeAttachFocusHold(key)).toBe(false);
  });

  it("holds nothing for a revealed cell, which is the one the user is moved to", () => {
    const placement = sweepPlacement();
    const state = placement.place(grid(), -1, { id: S(901), reveal: true }, "/w");
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(false);
  });

  it("holds each unrevealed cell of a mixed sweep and only those", () => {
    const placement = sweepPlacement();
    let state = placement.place(grid(), -1, { id: S(902), reveal: true }, "/w");
    state = placement.place(state, -1, { id: S(903), reveal: false }, "/w");
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(false);
    expect(takeAttachFocusHold(keyOfUid(state, 2))).toBe(true);
  });

  it("holds nothing when a full grid places nothing", () => {
    const placement = sweepPlacement();
    const full = grid(MAX_TERMINALS);
    expect(placement.place(full, -1, { id: S(904), reveal: false }, "/w")).toBe(full);
    // The cell it would have made gets the next uid; no hold names it, because there is no such cell.
    expect(full.cells.some((c) => c.uid === full.nextUid)).toBe(false);
  });

  it("drops, after the render, a hold its cell did not use", async () => {
    const placement = sweepPlacement();
    const state = placement.place(grid(), -1, { id: S(905), reveal: false }, "/w");
    await placement.settle();
    await nextTick();
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(false);
  });

  it("takes the row's cwd, or the fallback when it has none", () => {
    const placement = sweepPlacement();
    expect(placement.place(grid(), -1, { id: S(906), cwd: "/proj" }, "/fallback").cells[1].cwd).toBe("/proj");
    expect(placement.place(grid(), -1, { id: S(907) }, "/fallback").cells[1].cwd).toBe("/fallback");
  });
});
