import { describe, expect, it } from "vitest";
import { cellIdOfSlotKey, cellSlotKey, slotKeyOfUid, uidOfSlotKey } from "../../../src/components/cellSlotKey";
import { parseGridState } from "../../../src/components/gridTabs";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const SESSION = (n: number) => `${String(n).repeat(8)}-aaaa-aaaa-aaaa-aaaaaaaaaaaa`;

describe("cellSlotKey", () => {
  it("files a cell's terminal under its id", () => {
    expect(cellSlotKey(ID_A)).toBe(`cell-${ID_A}`);
    expect(cellIdOfSlotKey(cellSlotKey(ID_A))).toBe(ID_A);
  });

  it("reads no cell id out of a key that is not a cell's, or names none", () => {
    expect(cellIdOfSlotKey("single")).toBeNull();
    expect(cellIdOfSlotKey("ephemeral-1")).toBeNull();
    expect(cellIdOfSlotKey("cell-")).toBeNull();
    expect(cellIdOfSlotKey("")).toBeNull();
  });
});

describe("slotKeyOfUid / uidOfSlotKey", () => {
  const cells = [
    { uid: 0, id: ID_A },
    { uid: 1, id: ID_B },
  ];

  it("goes between a cell's number and its key both ways", () => {
    expect(slotKeyOfUid(cells, 1)).toBe(cellSlotKey(ID_B));
    expect(uidOfSlotKey(cells, cellSlotKey(ID_B))).toBe(1);
  });

  it("answers null for a number or a key no cell of the grid has", () => {
    expect(slotKeyOfUid(cells, 7)).toBeNull();
    expect(uidOfSlotKey(cells, cellSlotKey("33333333-3333-4333-8333-333333333333"))).toBeNull();
    expect(uidOfSlotKey(cells, "single")).toBeNull();
    expect(slotKeyOfUid([], 0)).toBeNull();
  });

  // The point of the key: reading the grid again numbers its cells afresh, and a cell's terminal is
  // still the one filed under its key.
  it("keeps a cell's key when a read numbers it again", () => {
    const stored = JSON.stringify({
      cells: [
        { uid: 5, id: ID_A, session: SESSION(1), cwd: null },
        { uid: 9, id: ID_B, session: SESSION(2), cwd: null },
      ],
    });
    const before = [
      { uid: 5, id: ID_A },
      { uid: 9, id: ID_B },
    ];
    const after = parseGridState(stored)?.cells ?? [];
    expect(after.map((cell) => cell.uid)).toEqual([0, 1]);
    expect(slotKeyOfUid(after, 1)).toBe(slotKeyOfUid(before, 9));
  });
});
