import { expect, it } from "vitest";
import { makeSyntheticCollectionResult } from "../../../common/collectionSeed";
import { mayEnlargeTile } from "../../../src/utils/drawnResult";

it("lets an agent's collection enlarge its cell, and not the one put there while its chat starts", () => {
  const seeded = makeSyntheticCollectionResult("u1", "works");
  expect(mayEnlargeTile(seeded)).toBe(false);
  expect(mayEnlargeTile({ ...seeded, syntheticCollection: undefined })).toBe(true);
});
