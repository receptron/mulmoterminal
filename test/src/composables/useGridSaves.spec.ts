// What is done in this tab saves the whole grid; what the server says of a cell changes that cell alone (#4216).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, nextTick, ref } from "vue";
import { mount } from "@vue/test-utils";
import type { Cell, GridState } from "../../../src/components/gridTabs";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { announceSlotSession } from "../../../src/composables/slotAnnouncements";

const mirror = vi.hoisted(() => ({ whole: [] as unknown[], one: [] as unknown[], stores: true }));
vi.mock("../../../src/composables/gridLayoutMirror", () => ({
  saveGridState: (state: GridState) => mirror.whole.push(state.cells.map(({ session }) => session)),
  saveCellChange: (cell: Cell, now: Cell | null) => {
    mirror.one.push([cell.id, now?.session ?? null]);
    return mirror.stores;
  },
}));
const { useGridSaves } = await import("../../../src/composables/useGridSaves");

const cellOf = (uid: number): Cell => ({ uid, id: `cell-${uid}`, session: `s-${uid}`, cwd: null });
const mountGrid = () => {
  const state = ref<GridState>({ cells: [0, 1, 2].map(cellOf), expanded: null, page: 0, nextUid: 3, sortMode: "manual" });
  const [first, second] = state.value.cells;
  if (!first || !second) throw new Error("no cells");
  const drop = (cell: Cell): void => {
    state.value = { ...state.value, cells: state.value.cells.filter(({ uid }) => uid !== cell.uid) };
  };
  const saves: ReturnType<typeof useGridSaves>[] = [];
  const Host = defineComponent({
    setup() {
      saves.push(useGridSaves(state));
      return () => null;
    },
  });
  const w = mount(Host);
  const close = (cell: Cell): void => saves.forEach((save) => save.dropForClose(cell, drop));
  return { state, first, second, close, turnPage: () => (state.value = { ...state.value, page: state.value.page + 1 }), w };
};

describe("useGridSaves", () => {
  beforeEach(() => Object.assign(mirror, { whole: [], one: [], stores: true }));

  it("saves the whole grid for what is done here, and one cell for each the server tells of", async () => {
    const { first, second, close, turnPage, w } = mountGrid();
    turnPage();
    await nextTick();
    expect(mirror.whole).toHaveLength(1);
    close(first);
    close(second);
    await nextTick();
    announceSlotSession(cellSlotKey("cell-2"), "s-new", null);
    await nextTick();
    expect(mirror.one).toEqual([
      ["cell-0", null],
      ["cell-1", null],
      ["cell-2", "s-new"],
    ]);
    expect(mirror.whole).toHaveLength(1);
    turnPage();
    await nextTick();
    expect(mirror.whole.at(-1)).toEqual(["s-new"]);
    w.unmount();
  });

  it("saves the whole grid when something done here is not saved yet", async () => {
    const { first, close, turnPage, w } = mountGrid();
    turnPage();
    close(first);
    await nextTick();
    expect(mirror.whole).toEqual([["s-1", "s-2"]]);
    w.unmount();
  });

  it("saves the whole grid when the one cell could not be", async () => {
    mirror.stores = false;
    const { first, close, w } = mountGrid();
    close(first);
    await nextTick();
    expect(mirror.whole).toEqual([["s-1", "s-2"]]);
    w.unmount();
  });

  it("saves a cell changed in place after one the server told of", async () => {
    const { state, first, second, close, w } = mountGrid();
    close(first);
    await nextTick();
    second.cwd = "/moved";
    await nextTick();
    expect(state.value.cells[0]?.cwd).toBe("/moved");
    expect(mirror.whole).toHaveLength(1);
    w.unmount();
  });

  it("changes nothing when the server names the session the cell already has", () => {
    const { state, w } = mountGrid();
    const before = state.value;
    announceSlotSession(cellSlotKey("cell-2"), "s-2", null);
    announceSlotSession("single", "s-new", null);
    expect(mirror.one).toEqual([]);
    expect(state.value).toBe(before);
    w.unmount();
  });

  it("stores where the session runs too, for an answer that only says that", () => {
    const { state, w } = mountGrid();
    announceSlotSession(cellSlotKey("cell-2"), "s-new", "/there");
    announceSlotSession(cellSlotKey("cell-1"), "s-1", "/here");
    expect(state.value.cells.map(({ session, cwd }) => [session, cwd])).toEqual([
      ["s-0", null],
      ["s-1", "/here"],
      ["s-new", "/there"],
    ]);
    expect(mirror.one).toHaveLength(2);
    w.unmount();
  });

  it("hears nothing once the grid is gone", () => {
    const { w } = mountGrid();
    w.unmount();
    announceSlotSession(cellSlotKey("cell-2"), "s-new", null);
    expect(mirror.one).toEqual([]);
  });
});
