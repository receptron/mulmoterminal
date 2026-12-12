// @vitest-environment node
import { describe, it, expect } from "vitest";
import { MAX_STEM_CHARS, fileStem } from "../../../../server/backends/dataSources/fileStem";

describe("fileStem", () => {
  it("leaves e-Stat and EDINET ids as they are", () => {
    expect(fileStem("0003448228")).toBe("0003448228");
    expect(fileStem("S100TOYO")).toBe("S100TOYO");
  });

  it("replaces what a file name should not carry", () => {
    expect(fileStem("FM08'FXERD01,A%B")).toBe("FM08_FXERD01_A_B");
    expect(fileStem("../x/y")).toBe("___x_y");
    expect(fileStem("IR01'MADR1Z@D")).toBe("IR01_MADR1Z@D");
  });

  const longId = (last: string) =>
    "CO'" + Array.from({ length: 19 }, (_, index) => `TK99F0000601GCQ000${String(index).padStart(2, "0")}`).join(",") + "," + last;

  it("cuts a long id to the limit, ending in a digest of the whole id", () => {
    const stem = fileStem(longId("TK99F0000601GCQ00099"));
    expect(stem).toHaveLength(MAX_STEM_CHARS);
    expect(stem).toMatch(/^CO_TK99F0000601GCQ00000_.*-[0-9a-f]{12}$/);
    expect(fileStem(longId("TK99F0000601GCQ00099"))).toBe(stem);
  });

  it("gives two long ids that differ only past the cut different stems", () => {
    expect(fileStem(longId("TK99F0000601GCQ00098"))).not.toBe(fileStem(longId("TK99F0000601GCQ00099")));
  });

  it("keeps an id of exactly the limit whole", () => {
    expect(fileStem("A".repeat(MAX_STEM_CHARS))).toBe("A".repeat(MAX_STEM_CHARS));
    expect(fileStem("A".repeat(MAX_STEM_CHARS + 1))).toHaveLength(MAX_STEM_CHARS);
  });
});
