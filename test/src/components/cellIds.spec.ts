import { describe, expect, it } from "vitest";
import { isUuid, newCellId, storedCellIds } from "../../../src/components/cellIds";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

/** A generator that names each id it makes, so a test can say which cells were given a new one. */
function counter(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `new-${n}`;
  };
}

describe("newCellId", () => {
  it("makes a UUID, and a different one each time", () => {
    const first = newCellId();
    expect(isUuid(first)).toBe(true);
    expect(newCellId()).not.toBe(first);
  });
});

describe("storedCellIds", () => {
  it("keeps every stored id that is a UUID nobody before it holds, in order", () => {
    expect(storedCellIds([A, B], counter())).toEqual([A, B]);
  });

  it("gives a new id to a cell stored with none, or with one that is not a UUID", () => {
    expect(storedCellIds([undefined, null, 7, "", "cell-1", `${A}x`, { id: A }], counter())).toEqual([
      "new-1",
      "new-2",
      "new-3",
      "new-4",
      "new-5",
      "new-6",
      "new-7",
    ]);
  });

  it("keeps the first holder of a repeated id and gives the later ones new ids", () => {
    expect(storedCellIds([A, B, A, A], counter())).toEqual([A, B, "new-1", "new-2"]);
  });

  it("gives a later cell a new id when an id made for an earlier one is the one it holds", () => {
    const made = [A, "new-2"];
    expect(storedCellIds([undefined, A], () => made.shift() ?? "spent")).toEqual([A, "new-2"]);
  });

  it("answers nothing for no cells", () => {
    expect(storedCellIds([], counter())).toEqual([]);
  });
});
