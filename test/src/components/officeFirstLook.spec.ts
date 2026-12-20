import { describe, it, expect } from "vitest";
import { firstOfficePlace, type OfficeFirstPlace } from "../../../src/components/officeFirstLook";

describe("firstOfficePlace", () => {
  const cases: [number | null, number | null, OfficeFirstPlace][] = [
    [2, 3, "documents"],
    [1, 0, "documents"],
    [1, null, "documents"],
    [0, 2, "collections"],
    [null, 2, "collections"],
    [0, 0, "documents"],
    [0, null, "chat"],
    [null, 0, "chat"],
    [null, null, "chat"],
  ];
  it.each(cases)("documents %s, collections %s opens %s", (documents, collections, place) => {
    expect(firstOfficePlace(documents, collections)).toBe(place);
  });
});
