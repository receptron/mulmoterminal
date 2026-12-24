// @vitest-environment jsdom
// What useShownCells answers between a change and the render, which its readers in GridView act on (#4288).
import { afterEach, describe, expect, it } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { officeMode } from "../../../src/composables/officeMode";
import { useShownCells } from "../../../src/composables/useShownCells";
import { seededRandom } from "../../helpers/seededRandom";
import { PAGE_SIZE, type Cell, type GridState } from "../../../src/components/gridTabs";

const cellOf = (uid: number): Cell => ({ uid, id: `c${uid}`, session: `s${uid}`, cwd: null });
const upTo = (count: number, from = 0): number[] => Array.from({ length: count }, (_, n) => n + from);
const KEPT = 2 * PAGE_SIZE + 1;

let scope: EffectScope;
const setUp = () => {
  const cells = upTo(KEPT + 1).map(cellOf);
  const state = ref<GridState>({ cells, expanded: null, page: 0, nextUid: cells.length, sortMode: "auto" });
  const ordered = ref<Cell[]>([cellOf(KEPT), ...cells.slice(0, -1)]);
  scope = effectScope();
  const grid = scope.run(() => useShownCells(state, ordered, () => true));
  if (!grid) throw new Error("no scope");
  grid.onFocusCell(KEPT);
  const add = async (uids: readonly number[]): Promise<void> => {
    const added = uids.map(cellOf);
    state.value = { ...state.value, cells: [...state.value.cells, ...added] };
    ordered.value = [...added, ...ordered.value.filter(({ uid }) => uid !== KEPT), cellOf(KEPT)];
    await nextTick();
  };
  return { state, ordered, grid, add, shown: () => grid.displayCells.value.map(({ uid }) => uid) };
};
afterEach(() => scope.stop());

describe("useShownCells", () => {
  it("keeps the tile in use at once when a sort moves it away", () => {
    const { ordered, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    expect(shown()).toEqual([...upTo(PAGE_SIZE - 1), KEPT]);
  });

  it("does not take it to another page, before any watcher has run", () => {
    const { state, ordered, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    state.value = { ...state.value, page: 1 };
    expect(shown()).toEqual(upTo(PAGE_SIZE, PAGE_SIZE));
  });

  it("nor into another order", () => {
    const { state, ordered, shown } = setUp();
    state.value = { ...state.value, sortMode: "priority" };
    ordered.value = upTo(KEPT + 1).map(cellOf);
    expect(shown()).toEqual(upTo(PAGE_SIZE));
  });

  it("does not leave out a cell just added", async () => {
    const { ordered, add, shown } = setUp();
    await add([100]);
    ordered.value = [...upTo(PAGE_SIZE - 1).map(cellOf), cellOf(100), cellOf(KEPT)];
    expect(shown()).toEqual([...upTo(PAGE_SIZE - 2), 100, KEPT]);
  });

  it("does not leave out the one gone to when added ones fill the page, though it was the first of them", async () => {
    const { grid, add, shown } = setUp();
    const uids = upTo(PAGE_SIZE, 100);
    await add(uids);
    grid.goingTo(100);
    expect(shown()).toEqual([100, ...uids.slice(2), KEPT]);
  });

  it("moves no tile either when another one is used right after a change of the order", async () => {
    const { ordered, grid, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    const before = shown();
    grid.onFocusCell(0);
    expect(shown()).toEqual(before);
    await nextTick();
    expect(shown()).toEqual(before);
  });

  it("does not leave out the one gone to before the order changed", () => {
    const { ordered, grid, shown } = setUp();
    grid.goingTo(PAGE_SIZE - 1);
    ordered.value = upTo(KEPT + 1).map(cellOf);
    expect(shown()).toEqual([...upTo(PAGE_SIZE - 2), PAGE_SIZE - 1, KEPT]);
  });

  it("does not leave out the one gone to before, which has the keyboard, for the next one gone to", async () => {
    const { ordered, grid, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    await nextTick();
    grid.goingTo(PAGE_SIZE - 1);
    grid.onFocusCell(PAGE_SIZE - 1);
    grid.goingTo(PAGE_SIZE - 2);
    const both = [...upTo(PAGE_SIZE - 3), PAGE_SIZE - 2, PAGE_SIZE - 1, KEPT];
    expect(shown()).toEqual(both);
    grid.onFocusCell(PAGE_SIZE - 2);
    await nextTick();
    expect(shown()).toEqual(both);
  });

  // Pressing a button in a tile focuses it before the click: a tile that moved in between would not get that click.
  it("moves no tile when another one is used, until the order changes", async () => {
    const { ordered, grid, add, shown } = setUp();
    await add([100]);
    ordered.value = [...upTo(PAGE_SIZE - 1).map(cellOf), cellOf(100), cellOf(PAGE_SIZE - 1), cellOf(KEPT)];
    const before = shown();
    expect(before.slice(-2)).toEqual([100, KEPT]);
    grid.onFocusCell(100);
    await nextTick();
    expect(shown()).toEqual(before);
    const other = [cellOf(200), ...ordered.value];
    ordered.value = other;
    expect(shown()).toEqual([200, ...upTo(PAGE_SIZE - 2), 100]);
    await nextTick();
    ordered.value = other.slice(1);
    expect(shown()).toEqual([...upTo(PAGE_SIZE - 1), 100]);
  });

  // Settled in the patch that leaves the office, where the terminals that mount are held back from the keyboard.
  it.each([
    { chatHadKeyboard: true, last: PAGE_SIZE - 1 },
    { chatHadKeyboard: false, last: KEPT },
  ])("leaves the office with $last on the page when its chat had the keyboard: $chatHadKeyboard", async ({ chatHadKeyboard, last }) => {
    const { state, ordered, grid, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    officeMode.value = true;
    state.value = { ...state.value, expanded: 0 };
    await nextTick();
    if (chatHadKeyboard) grid.onFocusCell(0);
    officeMode.value = false;
    state.value = { ...state.value, expanded: null };
    await nextTick();
    expect(shown()).toEqual([...upTo(PAGE_SIZE - 1), last]);
  });

  it("keeps one used on the page just turned to, when the order changes before any watcher has run", async () => {
    const { state, ordered, grid, shown } = setUp();
    ordered.value = upTo(KEPT + 1).map(cellOf);
    await nextTick();
    state.value = { ...state.value, page: 1 };
    grid.onFocusCell(PAGE_SIZE);
    ordered.value = ordered.value.slice(1);
    const before = shown();
    expect(before).toContain(PAGE_SIZE);
    await nextTick();
    expect(shown()).toEqual(before);
  });

  it("moves no tile when one is used, and keeps the one used last, whatever came before", async () => {
    const RUNS = 60;
    const STEPS = 25;
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = seededRandom(seed);
      const { ordered, grid, add, shown } = setUp();
      const trail: string[] = [];
      let used = KEPT;
      let nextUid = 100;
      const steps = {
        use: () => {
          used = random.pick(shown());
          const before = shown();
          grid.onFocusCell(used);
          expect(shown(), `seed ${seed}: ${trail.join()} use ${used}`).toEqual(before);
        },
        goTo: () => {
          const target = random.pick(ordered.value.slice(0, PAGE_SIZE)).uid;
          grid.goingTo(target);
          expect(shown(), `seed ${seed}: ${trail.join()} go to ${target}`).toContain(target);
        },
        sort: () => {
          const from = random.below(ordered.value.length);
          const moved = ordered.value.slice(from, from + 1);
          const rest = ordered.value.filter((_, index) => index !== from);
          const to = random.below(rest.length);
          ordered.value = [...rest.slice(0, to), ...moved, ...rest.slice(to)];
        },
        add: () => add([nextUid++]),
      };
      for (let step = 0; step < STEPS; step++) {
        const name = random.pick(["use", "goTo", "sort", "sort", "add"] as const);
        await steps[name]();
        trail.push(name);
        const before = shown();
        if (random.below(2) === 0) await nextTick();
        expect(shown(), `seed ${seed}: ${trail.join()}`).toEqual(before);
        expect(shown(), `seed ${seed}: ${trail.join()} used ${used}`).toContain(used);
        expect(shown()).toHaveLength(PAGE_SIZE);
      }
      scope.stop();
    }
  });
});
