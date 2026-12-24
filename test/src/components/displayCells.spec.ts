// @vitest-environment node
// Which cells the grid renders: the page, the whole list while zoomed, and the one the collection
// pane claimed wherever it sits (#2001).
import { describe, it, expect } from "vitest";
import { cellsToDisplay } from "../../../src/components/displayCells";

const cells = (count: number) => Array.from({ length: count }, (_, i) => ({ uid: i, session: `s${i}` }));
const sessions = (rows: { session: string | null }[]) => rows.map((r) => r.session);

describe("cellsToDisplay", () => {
  const twelve = cells(12); // more than one page of nine

  it("shows one page while un-zoomed", () => {
    expect(cellsToDisplay(twelve, 0, false, null)).toHaveLength(9);
    expect(sessions(cellsToDisplay(twelve, 1, false, null))).toEqual(["s9", "s10", "s11"]);
  });

  it("shows everything while zoomed, page or no page", () => {
    expect(cellsToDisplay(twelve, 0, true, null)).toHaveLength(12);
  });

  // The claimed cell has to be rendered or there is nothing for the pane to teleport — and a chat
  // pushed onto another page would silently vanish from the collection it belongs to.
  it("adds a claimed cell from another page, without disturbing the page", () => {
    const shown = cellsToDisplay(twelve, 0, false, "s11");
    expect(shown).toHaveLength(10);
    expect(sessions(shown).slice(0, 9)).toEqual(sessions(twelve).slice(0, 9));
    expect(sessions(shown)).toContain("s11");
  });

  it("adds nothing when the claimed cell is already on the page", () => {
    expect(cellsToDisplay(twelve, 0, false, "s2")).toHaveLength(9);
  });

  // A claim for a session with no cell — it ended, or the grid was full when it started.
  it("adds nothing for a session the grid does not have", () => {
    expect(cellsToDisplay(twelve, 0, false, "gone")).toHaveLength(9);
    expect(cellsToDisplay(twelve, 0, false, undefined)).toHaveLength(9);
  });

  // The claim names this machine's session (#4157): a remote cell carrying the same id on the page
  // is another conversation, and the local one is still added.
  it("adds the local claimed cell when a remote cell on the page carries the same id", () => {
    const rows = [{ uid: 0, session: "s11", remoteHost: "box" }, ...cells(11).slice(1), { uid: 11, session: "s11" }];
    const shown = cellsToDisplay(rows, 0, false, "s11");
    expect(shown).toHaveLength(10);
    expect(shown[9]).toEqual({ uid: 11, session: "s11" });
  });

  it("never hands back the array it was given", () => {
    expect(cellsToDisplay(twelve, 0, true, null)).not.toBe(twelve);
  });
});

// The tile in use stays on its page when a sort puts it on another one (#4288).
describe("cellsToDisplay with a tile to keep", () => {
  const rows = cells(21);
  const uids = (page: number, kept: number | null, claimed: string | null = null, wanted: number[] = []) =>
    cellsToDisplay(rows, page, false, claimed, kept === null ? null : { uid: kept, wanted: new Set(wanted) }).map(({ uid }) => uid);
  const pageOf = (page: number) => uids(page, null);

  it("puts it last when it is sorted after the page, first when before, in the place of the tile there", () => {
    expect(uids(1, 20)).toEqual([...pageOf(1).slice(0, -1), 20]);
    expect(uids(1, 2)).toEqual([2, ...pageOf(1).slice(1)]);
  });

  it("changes nothing when it is on the page, or gone", () => {
    [0, 4, 8, 99].forEach((kept) => expect(uids(0, kept)).toEqual(pageOf(0)));
  });

  it("never changes how many tiles a page has, nor moves another tile", () => {
    const cases = [0, 1, 2].flatMap((page) => rows.map(({ uid }) => ({ page, uid })));
    cases.forEach(({ page, uid }) => {
      const sorted = pageOf(page);
      const shown = uids(page, uid);
      expect(shown).toContain(uid);
      expect(shown.map((other, at) => (other === uid ? sorted[at] : other))).toEqual(sorted);
    });
  });

  it("shows an empty page as empty", () => {
    expect(uids(3, 2)).toEqual([]);
  });

  it("keeps the order while zoomed", () => {
    expect(cellsToDisplay(rows, 0, true, null, { uid: 20, wanted: new Set() })).toEqual(rows);
  });

  it("adds a claimed cell that the kept one left out", () => {
    expect(uids(0, 20, "s8")).toEqual([...pageOf(0).slice(0, -1), 20, 8]);
  });

  it("leaves out the nearest tile that is not wanted", () => {
    expect(uids(0, 20, null, [8, 7])).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 20]);
    expect(uids(1, 0, null, [9])).toEqual([0, 9, 11, 12, 13, 14, 15, 16, 17]);
  });

  it("leaves none out when all are wanted and there is room, and the last one when there is not", () => {
    expect(uids(2, 0, null, [18, 19, 20])).toEqual([0, 18, 19, 20]);
    expect(uids(0, 20, null, pageOf(0))).toEqual([...pageOf(0).slice(0, -1), 20]);
  });
});
