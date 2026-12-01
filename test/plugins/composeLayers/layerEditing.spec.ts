import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { readComposition, type Composition } from "../../../plugins/composeLayers/composition";
import { changeLayer, duplicateLayer, moveLayer, removeLayer, selectionAfterMove } from "../../../plugins/composeLayers/layerEditing";

const SAMPLES = 300;
const doc = (names: string[]): Composition => readComposition({ layers: names.map((name) => ({ kind: "fill", name })) }).composition;
const names = (composition: Composition): string[] => composition.layers.map((layer) => layer.name);

describe("changeLayer", () => {
  it("lays the change over the layer and reads it again, clamping what is out of range", () => {
    const changed = changeLayer(doc(["a", "b"]), 1, { x: 5, opacity: 400, colour: "#F00" });
    expect(changed.layers[1]).toMatchObject({ x: 5, opacity: 100, colour: "#ff0000" });
    expect(changed.layers[0]).toEqual(doc(["a", "b"]).layers[0]);
  });

  it("numbers a new name another layer has, and never renames that other layer", () => {
    expect(names(changeLayer(doc(["logo", "title", "logo 2"]), 1, { name: "logo" }))).toEqual(["logo", "logo 3", "logo 2"]);
    expect(names(changeLayer(doc(["logo", "title"]), 0, { name: "title" }))).toEqual(["title 2", "title"]);
    expect(names(changeLayer(doc(["logo"]), 0, { name: "  " }))).toEqual(["fill"]);
  });

  it("locks and unlocks, writing the lock only while it is on", () => {
    const locked = changeLayer(doc(["a"]), 0, { locked: true });
    expect(locked.layers[0]?.locked).toBe(true);
    expect(changeLayer(locked, 0, { locked: false }).layers[0]).not.toHaveProperty("locked");
  });

  it("leaves the document alone for a layer that is not there", () => {
    const original = doc(["a"]);
    expect(changeLayer(original, 3, { x: 1 })).toBe(original);
  });
});

describe("moveLayer", () => {
  it("moves a layer within the stack and ignores a move out of it", () => {
    expect(names(moveLayer(doc(["a", "b", "c"]), 0, 2))).toEqual(["b", "c", "a"]);
    expect(names(moveLayer(doc(["a", "b", "c"]), 2, 0))).toEqual(["c", "a", "b"]);
    const original = doc(["a", "b"]);
    [
      [0, -1],
      [1, 2],
      [5, 0],
      [1, 1],
    ].forEach(([from, to]) => expect(moveLayer(original, from ?? 0, to ?? 0)).toBe(original));
  });

  it("keeps the selection on the layer it was on, whatever moves", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const count = 1 + random.below(7);
      const original = doc(Array.from({ length: count }, (_unused, index) => `layer ${index}`));
      const from = random.below(count);
      const to = random.below(count);
      const selected = random.below(count);
      const moved = moveLayer(original, from, to);
      const after = selectionAfterMove(selected, from, to);
      expect(after === null ? null : moved.layers[after]?.name).toBe(original.layers[selected]?.name);
    });
    expect(selectionAfterMove(null, 0, 1)).toBeNull();
  });
});

describe("duplicateLayer and removeLayer", () => {
  it("puts the copy just above the original under a name no layer has", () => {
    expect(names(duplicateLayer(doc(["a", "logo", "logo 2"]), 1))).toEqual(["a", "logo", "logo 3", "logo 2"]);
    const original = doc(["a"]);
    expect(duplicateLayer(original, 4)).toBe(original);
  });

  it("removes the layer, and nothing for one that is not there", () => {
    expect(names(removeLayer(doc(["a", "b"]), 0))).toEqual(["b"]);
    const original = doc(["a"]);
    expect(removeLayer(original, 1)).toBe(original);
  });
});
