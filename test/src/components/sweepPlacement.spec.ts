// What a sweep of waiting sessions does with keyboard focus (#4046). A cell added with
// `reveal: false` still mounts, and attaching a terminal focuses it; the sweep hands focus back to
// whatever held it, but only when every cell it added asked not to be revealed.
import { describe, it, expect, afterEach } from "vitest";
import { keepsFocus, sweepPlacement } from "../../../src/components/sweepPlacement";
import type { GridState } from "../../../src/components/gridTabs";

const S = (n: number) => `${String(n).repeat(8)}-bbbb-bbbb-bbbb-bbbbbbbbbbbb`;
const grid = (): GridState => ({ cells: [{ uid: 0, id: "cell-0", session: S(1), cwd: "/w" }], expanded: 0, page: 0, nextUid: 1, sortMode: "manual" });

describe("keepsFocus", () => {
  it("is true only when the sweep added something and every addition was unrevealed", () => {
    expect(keepsFocus([false])).toBe(true);
    expect(keepsFocus([false, false])).toBe(true);
    expect(keepsFocus([])).toBe(false);
    expect(keepsFocus([false, true])).toBe(false);
    expect(keepsFocus([false, undefined])).toBe(false);
    expect(keepsFocus(["false"])).toBe(false);
  });
});

describe("sweepPlacement", () => {
  const own = document.createElement("textarea");
  const worker = document.createElement("textarea");
  document.body.append(own, worker);
  afterEach(() => own.blur());

  // The mount is simulated by focusing the worker between place and settle, which is where the
  // real attach runs: in the render the settle waits for.
  const sweep = async (reveals: unknown[]) => {
    const placement = sweepPlacement();
    own.focus();
    let state = grid();
    reveals.forEach((reveal, i) => {
      state = placement.place(state, -1, { id: S(i + 2), agent: "claude", cwd: "/w", reveal }, null);
    });
    worker.focus();
    await placement.settle();
    return { state, focused: document.activeElement };
  };

  it("hands focus back after an unrevealed placement", async () => {
    const { state, focused } = await sweep([false]);
    expect(focused).toBe(own);
    expect(state.expanded).toBe(0);
    expect(state.cells.map((c) => c.session)).toEqual([S(1), S(2)]);
  });

  it("leaves focus on the new cell when any placement was revealed", async () => {
    expect((await sweep([true])).focused).toBe(worker);
    expect((await sweep([false, true])).focused).toBe(worker);
  });

  it("starts each sweep afresh", async () => {
    const placement = sweepPlacement();
    own.focus();
    placement.place(grid(), -1, { id: S(2), reveal: true }, null);
    await placement.settle();
    placement.place(grid(), -1, { id: S(3), reveal: false }, null);
    worker.focus();
    await placement.settle();
    expect(document.activeElement).toBe(own);
  });

  it("takes the row's cwd, or the fallback when it has none", () => {
    const placement = sweepPlacement();
    expect(placement.place(grid(), -1, { id: S(2), cwd: "/proj" }, "/fallback").cells[1].cwd).toBe("/proj");
    expect(placement.place(grid(), -1, { id: S(3) }, "/fallback").cells[1].cwd).toBe("/fallback");
  });
});
