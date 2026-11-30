import { afterEach, describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";
import { setOfficeMode } from "../../../src/composables/officeMode";
import { useOfficeCell } from "../../../src/composables/useOfficeCell";
import type { Cell, GridState } from "../../../src/components/gridTabs";

const WORKSPACE = "/home/me/mulmoclaude";
const cell = (uid: number, cwd: string): Cell => ({ uid, session: `s${uid}`, cwd });

function setup(cells: Cell[], workspace: string | null = WORKSPACE) {
  const state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded: null, sortMode: "manual" });
  const dir = ref<string | null>(workspace);
  useOfficeCell(state, dir);
  return { state, dir };
}

afterEach(() => setOfficeMode(false));

describe("useOfficeCell", () => {
  it("leaves the grid alone outside office mode", () => {
    const { state } = setup([cell(1, WORKSPACE)]);
    expect(state.value.expanded).toBeNull();
  });

  it("enlarges the workspace's Claude cell on coming up in office mode", () => {
    setOfficeMode(true);
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    expect(state.value.expanded).toBe(2);
  });

  it("starts one when the grid holds none", () => {
    setOfficeMode(true);
    const { state } = setup([cell(1, "/repo")]);
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).toBe(2);
  });

  it("waits for the workspace directory, which arrives with the config", async () => {
    setOfficeMode(true);
    const { state, dir } = setup([cell(1, "/repo")], null);
    expect(state.value.cells).toHaveLength(1);
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBe(2);
  });

  it("acts when the mode is entered after the grid came up", async () => {
    const { state } = setup([cell(1, WORKSPACE)]);
    setOfficeMode(true);
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });

  // After the entry the grid is the user's: collapsing the cell must not be undone by a config reload.
  it("acts once per entry, and again after the mode was left and re-entered", async () => {
    setOfficeMode(true);
    const { state, dir } = setup([cell(1, WORKSPACE)]);
    state.value = { ...state.value, expanded: null };
    dir.value = "/elsewhere";
    await nextTick();
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBeNull();
    setOfficeMode(false);
    await nextTick();
    setOfficeMode(true);
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });
});
