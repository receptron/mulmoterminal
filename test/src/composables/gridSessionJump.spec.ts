// Going to a grid cell from a screen that knows only this machine's session ids (the GitHub board).
import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { gridSessionJump, useGridSessionJump } from "../../../src/composables/gridSessionJump";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import type { Cell, GridState } from "../../../src/components/gridTabs";

vi.mock("../../../src/router", () => ({ router: { currentRoute: { value: { name: "terminals" } }, push: vi.fn() } }));

const connected = new Set<string>();
vi.mock("../../../src/composables/useTerminalConnections", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  slotHoldsSession: (key: string) => connected.has(key),
}));

const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const cell = (uid: number, remoteHost?: string): Cell => ({ uid, id: `test-cell-${uid}`, session: B, cwd: "/w", ...(remoteHost ? { remoteHost } : {}) });
const grid = (cells: Cell[]): GridState => ({ cells, expanded: null, page: 0, nextUid: cells.length + 1, sortMode: "manual" });

const withJump = (cells: Cell[]) => {
  const jumped: number[] = [];
  const Host = defineComponent({
    setup() {
      useGridSessionJump(ref(grid(cells)), (uid) => jumped.push(uid));
      return () => h("div");
    },
  });
  const w = mount(Host);
  return { w, jumped };
};

afterEach(() => {
  gridSessionJump.value = null;
});

// The board's sessions are this machine's (#4157): a remote cell with the same id is another
// conversation, and going to it would show the wrong terminal.
describe("gridSessionJump", () => {
  it("goes to the local cell, not a remote one earlier in the grid with the same session", () => {
    const { w, jumped } = withJump([cell(1, "box"), cell(2)]);
    expect(gridSessionJump.value?.has(B)).toBe(true);
    gridSessionJump.value?.goTo(B);
    expect(jumped).toEqual([2]);
    w.unmount();
  });

  it("holds a session only while its own cell is connected to it", () => {
    const { w } = withJump([cell(1, "box"), cell(2)]);
    connected.add(cellSlotKey("test-cell-1"));
    expect(gridSessionJump.value?.holds(B)).toBe(false);
    connected.add(cellSlotKey("test-cell-2"));
    expect(gridSessionJump.value?.holds(B)).toBe(true);
    expect(gridSessionJump.value?.holds("another")).toBe(false);
    w.unmount();
  });

  it("finds nothing when only a remote cell carries the session", () => {
    const { w, jumped } = withJump([cell(1, "box")]);
    expect(gridSessionJump.value?.has(B)).toBe(false);
    gridSessionJump.value?.goTo(B);
    expect(jumped).toEqual([]);
    w.unmount();
  });
});
