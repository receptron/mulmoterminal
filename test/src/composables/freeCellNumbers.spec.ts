import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { keepNextCellNumberFree } from "../../../src/composables/freeCellNumbers";
import { insertCellAfter, type Cell, type GridState } from "../../../src/components/gridTabs";

const cell = (uid: number): Cell => ({ uid, id: `test-cell-${uid}`, session: `s${uid}`, cwd: "/repo" });
const grid = (cells: Cell[], nextUid: number): GridState => ({ cells, nextUid, page: 0, expanded: null, sortMode: "manual" });
const AT_THE_END = -1;

/** A grid read back from storage while the page stayed loaded: its cells are numbered from their
 *  position again, and connections are still filed under the numbers they had before. */
function setup(nextUid: number, connections: number[]) {
  const state = ref(grid([cell(0), cell(1)], nextUid));
  const held = new Set(connections);
  keepNextCellNumberFree(state, (uid) => held.has(uid));
  return { state, held };
}

const addCell = (state: { value: GridState }): number => {
  const uid = state.value.nextUid;
  state.value = insertCellAfter(state.value, AT_THE_END, { session: null, cwd: "/repo" });
  return uid;
};

describe("keepNextCellNumberFree", () => {
  it("leaves the grid as it is on a page that holds no connection the grid does not number", () => {
    const { state } = setup(2, [0, 1]);
    const before = state.value;
    expect(state.value).toBe(before);
    expect(addCell(state)).toBe(2);
  });

  it("moves the next number past a connection left under it, as soon as the grid is read", () => {
    const { state } = setup(2, [0, 1, 2, 3]);
    expect(state.value.nextUid).toBe(4);
  });

  it("gives no new cell a number a connection is left under, however far ahead it is", () => {
    const { state, held } = setup(2, [0, 1, 4, 7]);
    const placed = [addCell(state), addCell(state), addCell(state), addCell(state)];
    expect(placed).toEqual([2, 3, 5, 6]);
    expect(placed.some((uid) => held.has(uid))).toBe(false);
    expect(state.value.nextUid).toBe(8);
  });
});
