// @vitest-environment node
// A session id this machine reports names one of its own cells, never a remote one with the same id.
import { describe, it, expect } from "vitest";
import { isLocalCellOf, localCellOf, localSessionIds } from "../../../src/components/localSessionCell";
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
