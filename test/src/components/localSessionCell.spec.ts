// @vitest-environment node
// A session id this machine reports names one of its own cells, never a remote one with the same id.
import { describe, it, expect } from "vitest";
import { isLocalCellOf, localCellOf, localOpenCwds, localSessionIds } from "../../../src/components/localSessionCell";
import { seededRandom } from "../../helpers/seededRandom";

const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("isLocalCellOf", () => {
  it.each([
    ["a local cell running it", { session: B }, true],
    ["a local cell with remoteHost undefined", { session: B, remoteHost: undefined }, true],
    ["a local cell with an empty host", { session: B, remoteHost: "" }, true],
    ["a remote cell running it", { session: B, remoteHost: "box" }, false],
    ["a local cell running another", { session: C }, false],
    ["a cell with no session yet", { session: null }, false],
  ])("%s -> %s", (_name, cell, expected) => {
    expect(isLocalCellOf(cell, B)).toBe(expected);
  });
});

describe("localCellOf", () => {
  it("skips a remote cell earlier in the list", () => {
    const remote = { uid: 1, session: B, remoteHost: "box" };
    const local = { uid: 2, session: B };
    expect(localCellOf([remote, local], B)).toBe(local);
  });

  it("finds nothing when only a remote cell carries the session", () => {
    expect(localCellOf([{ uid: 1, session: B, remoteHost: "box" }], B)).toBeUndefined();
    expect(localCellOf([], B)).toBeUndefined();
  });

  // With no remote cell anywhere it is exactly the lookup it replaced. Generated grids, fixed seed.
  it("agrees with a lookup by session alone on grids with no remote cell (seed 4157)", () => {
    const random = seededRandom(4157);
    const sessions = [B, C, "dddddddd-dddd-4ddd-8ddd-dddddddddddd", null];
    const mismatches = Array.from({ length: 1000 }, () => {
      const cells = Array.from({ length: random.below(8) }, (_unused, uid) => ({ uid, session: random.pick(sessions) }));
      const wanted = random.pick([B, C]);
      return localCellOf(cells, wanted) === cells.find((cell) => cell.session === wanted) ? 0 : 1;
    }).reduce((sum: number, miss) => sum + miss, 0);
    expect(mismatches).toBe(0);
  });
});

describe("localSessionIds", () => {
  it("lists this machine's sessions in order, leaving out remote cells and cells with none", () => {
    expect(localSessionIds([{ session: B, remoteHost: "box" }, { session: C }, { session: null }, { session: B }])).toEqual([C, B]);
  });
});

describe("localOpenCwds", () => {
  it.each([
    ["a launched local cell", [{ session: B, cwd: "/a" }], ["/a"]],
    ["a launched remote cell", [{ session: B, cwd: "/a", remoteHost: "box" }], []],
    ["a local cell with an empty host", [{ session: B, cwd: "/a", remoteHost: "" }], ["/a"]],
    ["a cell not started yet", [{ session: null, cwd: "/a" }], []],
    ["a cell with an empty session", [{ session: "", cwd: "/a" }], []],
    ["a launched cell with no cwd", [{ session: B, cwd: null }], []],
    ["no cells", [], []],
  ])("%s", (_name, cells, expected) => {
    expect(localOpenCwds(cells)).toEqual(expected);
  });

  it("keeps the order and the repeats of the local cells, skipping a remote one with the same path", () => {
    const cells = [
      { session: B, cwd: "/a" },
      { session: C, cwd: "/a", remoteHost: "box" },
      { session: C, cwd: "/b" },
      { session: B, cwd: "/a" },
    ];
    expect(localOpenCwds(cells)).toEqual(["/a", "/b", "/a"]);
  });

  // With no remote cell anywhere it is exactly the list it replaced. Generated grids, fixed seed.
  it("agrees with the filter it replaced on grids with no remote cell (seed 4163)", () => {
    const random = seededRandom(4163);
    const sessions = [B, C, "", null];
    const cwds = ["/a", "/b", "", null];
    const replaced = (cells: { session: string | null; cwd: string | null }[]) =>
      cells
        .filter((c) => c.session)
        .map((c) => c.cwd)
        .filter((c): c is string => c !== null);
    const mismatches = Array.from({ length: 1000 }, () =>
      Array.from({ length: random.below(8) }, () => ({ session: random.pick(sessions), cwd: random.pick(cwds) })),
    ).filter((cells) => JSON.stringify(localOpenCwds(cells)) !== JSON.stringify(replaced(cells)));
    expect(mismatches).toEqual([]);
  });
});
