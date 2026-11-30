import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { MAX_BOX_PX } from "../../../plugins/composeLayers/layers";
import { boxContains, cornerPoint, CORNERS, dragBox, layerAt, type Corner, type TurnedBox } from "../../../plugins/composeLayers/boxEditing";
import { readComposition } from "../../../plugins/composeLayers/composition";

const CLOSE = 6;
const SAMPLES = 300;
const OPPOSITE: Record<Corner, Corner> = { nw: "se", ne: "sw", se: "nw", sw: "ne" };
const box: TurnedBox = { x: 100, y: 50, width: 200, height: 100, rotation: 0 };

describe("cornerPoint", () => {
  it("is the box's corner, and turns with it about the centre", () => {
    expect(cornerPoint(box, "nw")).toEqual({ x: 100, y: 50 });
    expect(cornerPoint(box, "se")).toEqual({ x: 300, y: 150 });
    const turned = cornerPoint({ ...box, rotation: 90 }, "nw");
    // A quarter turn clockwise brings the top-left corner to the top-right of the turned box.
    expect(turned.x).toBeCloseTo(250, CLOSE);
    expect(turned.y).toBeCloseTo(0, CLOSE);
  });
});

describe("dragBox", () => {
  const free = { constrain: false };

  it("moves the box by the drag", () => {
    expect(dragBox(box, "move", { x: 0, y: 0 }, { x: 15, y: -5 }, free)).toEqual({ ...box, x: 115, y: 45 });
  });

  it("resizes from a corner, holding the opposite corner where it was, at any turn", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const start: TurnedBox = {
        x: random.below(500),
        y: random.below(500),
        width: 20 + random.below(300),
        height: 20 + random.below(300),
        rotation: random.below(360) - 179,
      };
      const corner = random.pick(CORNERS);
      const from = cornerPoint(start, corner);
      const to = { x: from.x + random.below(80) - 40, y: from.y + random.below(80) - 40 };
      const resized = dragBox(start, corner, from, to, free);
      const held = cornerPoint(resized, OPPOSITE[corner]);
      const before = cornerPoint(start, OPPOSITE[corner]);
      expect(held.x).toBeCloseTo(before.x, CLOSE);
      expect(held.y).toBeCloseTo(before.y, CLOSE);
      expect(resized.rotation).toBe(start.rotation);
      // The dragged corner lands under the pointer unless a side reached its smallest size.
      if (resized.width > 1 && resized.height > 1) {
        expect(cornerPoint(resized, corner).x).toBeCloseTo(to.x, CLOSE);
        expect(cornerPoint(resized, corner).y).toBeCloseTo(to.y, CLOSE);
      }
    });
  });

  it("never shrinks a side below a pixel, even when dragged past the opposite corner", () => {
    const squashed = dragBox(box, "se", { x: 300, y: 150 }, { x: 0, y: 0 }, free);
    expect([squashed.width, squashed.height]).toEqual([1, 1]);
    expect(cornerPoint(squashed, "nw")).toEqual({ x: 100, y: 50 });
  });

  it("keeps the proportions with Shift, following whichever side grew the most", () => {
    const grown = dragBox(box, "se", { x: 300, y: 150 }, { x: 400, y: 160 }, { constrain: true });
    expect(grown.width / grown.height).toBeCloseTo(2, CLOSE);
    expect(grown.width).toBeCloseTo(300, CLOSE);
    expect(cornerPoint(grown, "nw")).toEqual({ x: 100, y: 50 });
  });

  it("shrinks with Shift when only one side is dragged inward, and follows the side that changed the most", () => {
    const shrunk = dragBox(box, "se", { x: 300, y: 150 }, { x: 280, y: 150 }, { constrain: true });
    expect(shrunk.width).toBeCloseTo(180, CLOSE);
    expect(shrunk.height).toBeCloseTo(90, CLOSE);
    // Width shrinks by a tenth, height grows by a twentieth: the shrink is the larger change.
    const mixed = dragBox(box, "se", { x: 300, y: 150 }, { x: 280, y: 155 }, { constrain: true });
    expect(mixed.width).toBeCloseTo(180, CLOSE);
  });

  it("keeps the proportions with Shift, at any turn and drag", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed + SAMPLES)).forEach((random) => {
      const start: TurnedBox = { x: 0, y: 0, width: 20 + random.below(300), height: 20 + random.below(300), rotation: random.below(360) - 179 };
      const corner = random.pick(CORNERS);
      const from = cornerPoint(start, corner);
      const resized = dragBox(start, corner, from, { x: from.x + random.below(400) - 200, y: from.y + random.below(400) - 200 }, { constrain: true });
      expect(resized.width / resized.height).toBeCloseTo(start.width / start.height, CLOSE);
      const held = cornerPoint(resized, OPPOSITE[corner]);
      expect(held.x).toBeCloseTo(cornerPoint(start, OPPOSITE[corner]).x, CLOSE);
    });
  });

  it("keeps the proportions with Shift even where a side meets its limit", () => {
    const wide: TurnedBox = { x: 0, y: 0, width: MAX_BOX_PX / 2, height: 100, rotation: 0 };
    const grown = dragBox(wide, "se", cornerPoint(wide, "se"), { x: MAX_BOX_PX * 2, y: 300 }, { constrain: true });
    expect(grown.width).toBe(MAX_BOX_PX);
    expect(grown.width / grown.height).toBeCloseTo(wide.width / wide.height, CLOSE);
    const shrunk = dragBox(wide, "se", cornerPoint(wide, "se"), { x: -MAX_BOX_PX, y: -500 }, { constrain: true });
    expect(Math.min(shrunk.width, shrunk.height)).toBeGreaterThanOrEqual(1);
    expect(shrunk.width / shrunk.height).toBeCloseTo(wide.width / wide.height, CLOSE);
  });

  it("leaves the turn as it was when the rotate drag passes over the centre", () => {
    const turned = { ...box, rotation: 30 };
    expect(dragBox(turned, "rotate", { x: 0, y: 0 }, { x: 200, y: 100 }, free).rotation).toBe(30);
  });

  it("turns the box to put the rotate handle under the pointer, snapping to 15 degrees with Shift", () => {
    const centre = { x: 200, y: 100 };
    expect(dragBox(box, "rotate", centre, { x: 200, y: 0 }, free).rotation).toBeCloseTo(0, CLOSE);
    expect(dragBox(box, "rotate", centre, { x: 300, y: 100 }, free).rotation).toBeCloseTo(90, CLOSE);
    expect(dragBox(box, "rotate", centre, { x: 200, y: 200 }, free).rotation).toBeCloseTo(180, CLOSE);
    expect(dragBox(box, "rotate", centre, { x: 100, y: 100 }, free).rotation).toBeCloseTo(-90, CLOSE);
    expect(dragBox(box, "rotate", centre, { x: 210, y: 0 }, { constrain: true }).rotation).toBe(0);
    expect(dragBox(box, "rotate", centre, { x: 230, y: 0 }, { constrain: true }).rotation).toBe(15);
  });
});

describe("boxContains and layerAt", () => {
  it("knows the inside of a turned box", () => {
    const turned = { ...box, rotation: 90 };
    // Turned a quarter, the box is 100 wide and 200 tall about the same centre.
    expect(boxContains(turned, { x: 200, y: 190 })).toBe(true);
    expect(boxContains(turned, { x: 290, y: 100 })).toBe(false);
    expect(boxContains(box, { x: 290, y: 100 })).toBe(true);
  });

  it("picks the topmost layer under the point that is shown and not locked", () => {
    const { layers } = readComposition({
      width: 100,
      height: 100,
      layers: [
        { kind: "fill", name: "back" },
        { kind: "fill", name: "card", x: 10, y: 10, width: 30, height: 30 },
        { kind: "fill", name: "hidden", visible: false },
        { kind: "fill", name: "pinned", locked: true },
      ],
    }).composition;
    expect(layerAt(layers, { x: 20, y: 20 })).toBe(1);
    expect(layerAt(layers, { x: 80, y: 80 })).toBe(0);
    expect(layerAt(layers, { x: 200, y: 200 })).toBeNull();
    expect(layerAt([], { x: 1, y: 1 })).toBeNull();
  });
});
