import { describe, expect, it } from "vitest";
import {
  PRIORITY_BLOCK_SIZE,
  blockChoices,
  blockOf,
  layoutByBlock,
  moveToBlock,
  moveWithinBlock,
  type PriorityLayout,
  type PriorityWrite,
  type RankedDir,
} from "../../../../src/components/settings/orderPriorityMoves";
import { orderByDirPriority } from "../../../../common/dirPriorityOrder";
import { seededRandom } from "../../../helpers/seededRandom";

const dirs = (...entries: [string, number | null][]): RankedDir[] => entries.map(([path, priority]) => ({ path, priority }));

// The layout the section would show for these directories, ordered exactly as the launcher orders them.
function layoutOf(list: RankedDir[]): PriorityLayout {
  const ranks = Object.fromEntries(list.flatMap((d) => (d.priority === null ? [] : [[d.path, d.priority]])));
  return layoutByBlock(orderByDirPriority(list, (d) => d.path, ranks));
}

function apply(list: RankedDir[], writes: PriorityWrite[]): RankedDir[] {
  return list.map((d) => ({ ...d, priority: writes.find((w) => w.path === d.path)?.priority ?? d.priority }));
}

const orderAfter = (list: RankedDir[], writes: PriorityWrite[]): string[] => {
  const layout = layoutOf(apply(list, writes));
  return [...layout.blocks.flatMap((b) => b.dirs), ...layout.unset].map((d) => d.path);
};

// Shaped like the maintainer's real launcher: one family in the 0s with a hand-inserted 65, another
// in the 2000s, and unranked directories after both.
const REAL = dirs(["mkt", 10], ["mt", 20], ["mt5", 60], ["mt6", 65], ["mc2", 80], ["orion", 2000], ["orion2", 2010], ["lab", null], ["zenn", null]);

describe("blockOf", () => {
  it.each([
    [0, 0],
    [999, 0],
    [1000, 1],
    [2010, 2],
    [-1, -1],
    [-1000, -1],
    [-1001, -2],
  ])("%i is in block %i", (priority, block) => {
    expect(blockOf(priority)).toBe(block);
  });
});

describe("layoutByBlock", () => {
  it("groups by block in display order and puts unset rows apart", () => {
    const layout = layoutOf(REAL);
    expect(layout.blocks.map((b) => [b.block, b.dirs.map((d) => d.path)])).toEqual([
      [0, ["mkt", "mt", "mt5", "mt6", "mc2"]],
      [2, ["orion", "orion2"]],
    ]);
    expect(layout.unset.map((d) => d.path)).toEqual(["lab", "zenn"]);
  });

  it("is empty for no directories", () => {
    expect(layoutByBlock([])).toEqual({ blocks: [], unset: [] });
  });

  it("holds only unset rows when nothing is ranked", () => {
    expect(layoutByBlock(dirs(["a", null]))).toEqual({ blocks: [], unset: dirs(["a", null]) });
  });
});

describe("moveWithinBlock", () => {
  it("swaps values with the row above, writing exactly those two", () => {
    expect(moveWithinBlock(layoutOf(REAL), "mt6", "up")).toEqual([
      { path: "mt6", priority: 60 },
      { path: "mt5", priority: 65 },
    ]);
  });

  it("moves the row one place and leaves every other value alone", () => {
    const writes = moveWithinBlock(layoutOf(REAL), "mt", "down");
    expect(orderAfter(REAL, writes)).toEqual(["mkt", "mt5", "mt", "mt6", "mc2", "orion", "orion2", "lab", "zenn"]);
    const values = (list: RankedDir[]) => list.map((d) => d.priority).sort();
    expect(values(apply(REAL, writes))).toEqual(values(REAL));
  });

  it.each([
    ["mkt", "up"],
    ["mc2", "down"],
    ["orion", "up"],
    ["orion2", "down"],
  ] as const)("does not cross a block edge: %s %s", (path, direction) => {
    expect(moveWithinBlock(layoutOf(REAL), path, direction)).toEqual([]);
  });

  it.each(["lab", "missing"])("offers nothing for %s (unset or unknown)", (path) => {
    expect(moveWithinBlock(layoutOf(REAL), path, "up")).toEqual([]);
  });

  describe("tied values", () => {
    const TIED = dirs(["a", 10], ["b", 20], ["c", 20], ["d", 30]);

    it("gives the moved row the free integer below the tie", () => {
      const writes = moveWithinBlock(layoutOf(TIED), "c", "up");
      expect(writes).toEqual([{ path: "c", priority: 19 }]);
      expect(orderAfter(TIED, writes)).toEqual(["a", "c", "b", "d"]);
    });

    it("moving the upper one down gives the same order", () => {
      expect(orderAfter(TIED, moveWithinBlock(layoutOf(TIED), "b", "down"))).toEqual(["a", "c", "b", "d"]);
    });

    it("uses the integer above when the one below is taken", () => {
      const list = dirs(["a", 19], ["b", 20], ["c", 20], ["d", 30]);
      const writes = moveWithinBlock(layoutOf(list), "c", "up");
      expect(writes).toEqual([{ path: "b", priority: 21 }]);
      expect(orderAfter(list, writes)).toEqual(["a", "c", "b", "d"]);
    });

    it("does not carry the row past a third tied row", () => {
      const list = dirs(["a", 20], ["b", 20], ["c", 20]);
      const writes = moveWithinBlock(layoutOf(list), "b", "up");
      expect(orderAfter(list, writes)).toEqual(["b", "a", "c"]);
    });

    it("offers nothing when both neighbouring integers are taken", () => {
      const list = dirs(["a", 19], ["b", 20], ["c", 20], ["d", 21]);
      expect(moveWithinBlock(layoutOf(list), "c", "up")).toEqual([]);
    });

    it("does not step out of the block to break a tie", () => {
      const list = dirs(["a", 1000], ["b", 1000], ["c", 1001]);
      expect(moveWithinBlock(layoutOf(list), "b", "up")).toEqual([]);
    });
  });
});

describe("moveToBlock", () => {
  it("appends to another block at its last rank + 10", () => {
    expect(moveToBlock(layoutOf(REAL), "mt", 2)).toEqual([{ path: "mt", priority: 2020 }]);
  });

  it("gives an unset row a rank at the end of the chosen block", () => {
    const writes = moveToBlock(layoutOf(REAL), "lab", 0);
    expect(writes).toEqual([{ path: "lab", priority: 90 }]);
    expect(orderAfter(REAL, writes).slice(0, 6)).toEqual(["mkt", "mt", "mt5", "mt6", "mc2", "lab"]);
  });

  it("starts an empty block at its first value", () => {
    expect(moveToBlock(layoutOf(REAL), "lab", 3)).toEqual([{ path: "lab", priority: 3000 }]);
    expect(moveToBlock(layoutOf(REAL), "lab", -1)).toEqual([{ path: "lab", priority: -1000 }]);
  });

  it("moves a row to the end of its own block", () => {
    expect(moveToBlock(layoutOf(REAL), "mt", 0)).toEqual([{ path: "mt", priority: 90 }]);
  });

  it("offers nothing for the row already last in that block", () => {
    expect(moveToBlock(layoutOf(REAL), "mc2", 0)).toEqual([]);
  });

  it("falls back to the highest free integer when +10 would leave the block", () => {
    const list = dirs(["a", 990], ["b", 995], ["x", null]);
    expect(moveToBlock(layoutOf(list), "x", 0)).toEqual([{ path: "x", priority: 999 }]);
  });

  it("offers nothing when the block's last value is the block's end", () => {
    const list = dirs(["a", 999], ["x", null]);
    expect(moveToBlock(layoutOf(list), "x", 0)).toEqual([]);
  });

  it("always lands inside the chosen block", () => {
    [-2, -1, 0, 1, 2, 3].forEach((block) => {
      const writes = moveToBlock(layoutOf(REAL), "zenn", block);
      writes.forEach((w) => expect(blockOf(w.priority)).toBe(block));
      expect(writes[0]?.priority).toBeLessThan((block + 1) * PRIORITY_BLOCK_SIZE);
    });
  });
});

describe("blockChoices", () => {
  it("lists the blocks in use and the next one", () => {
    expect(blockChoices(layoutOf(REAL))).toEqual([0, 2, 3]);
  });

  it("is just block 0 when nothing is ranked", () => {
    expect(blockChoices(layoutOf(dirs(["a", null])))).toEqual([0]);
  });

  it("keeps negative blocks in order", () => {
    expect(blockChoices(layoutOf(dirs(["a", -500], ["b", 10])))).toEqual([-1, 0, 1]);
  });
});

// Generated layouts: small value ranges so ties, crowded blocks and block edges come up often.
describe("properties over generated layouts", () => {
  const SEED = 3635;
  const CASES = 400;
  const random = seededRandom(SEED);
  const VALUES = [null, 997, 998, 999, 1000, 1001, 1002, 1010, 2000, 2000, 2001, -1, -1000];
  const generated = Array.from({ length: CASES }, () =>
    dirs(...Array.from({ length: 2 + random.below(6) }, (_, i): [string, number | null] => [`d${i}`, random.pick(VALUES)])),
  );

  const swapped = (order: string[], i: number, j: number): string[] =>
    order.map((p, k) => {
      if (k === i) return order[j] ?? p;
      if (k === j) return order[i] ?? p;
      return p;
    });

  interface WithinCase {
    list: RankedDir[];
    path: string;
    block: number;
    direction: "up" | "down";
  }
  const withinCases = (list: RankedDir[]): WithinCase[] =>
    layoutOf(list).blocks.flatMap((b) =>
      b.dirs.flatMap((d) => (["up", "down"] as const).map((direction) => ({ list, path: d.path, block: b.block, direction }))),
    );

  function checkWithin({ list, path, block, direction }: WithinCase): boolean {
    const writes = moveWithinBlock(layoutOf(list), path, direction);
    if (writes.length === 0) return false;
    const before = orderAfter(list, []);
    const at = before.indexOf(path);
    expect(orderAfter(list, writes)).toEqual(swapped(before, at, direction === "up" ? at - 1 : at + 1));
    writes.forEach((w) => expect(blockOf(w.priority)).toBe(block));
    return true;
  }

  it(`a move within a block shifts exactly that row by one place (seed ${SEED})`, () => {
    expect(generated.flatMap(withinCases).filter(checkWithin).length).toBeGreaterThan(CASES);
  });

  interface ToBlockCase {
    list: RankedDir[];
    path: string;
    block: number;
  }
  const toBlockCases = (list: RankedDir[]): ToBlockCase[] => list.flatMap((d) => blockChoices(layoutOf(list)).map((block) => ({ list, path: d.path, block })));

  function checkToBlock({ list, path, block }: ToBlockCase): boolean {
    const writes = moveToBlock(layoutOf(list), path, block);
    if (writes.length === 0) return false;
    const after = layoutOf(apply(list, writes));
    expect(after.blocks.find((b) => b.block === block)?.dirs.at(-1)?.path).toBe(path);
    const others = (order: string[]) => order.filter((p) => p !== path);
    expect(others(orderAfter(list, writes))).toEqual(others(orderAfter(list, [])));
    return true;
  }

  it(`moving to a block puts the row last in that block and leaves the rest in order (seed ${SEED})`, () => {
    expect(generated.flatMap(toBlockCases).filter(checkToBlock).length).toBeGreaterThan(CASES);
  });
});
