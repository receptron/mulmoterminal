import { describe, it, expect } from "vitest";
import {
  correctPerspective,
  hasPerspective,
  sourceQuad,
  squareToQuad,
  turnPerspective,
  turnPixels,
  type Perspective,
} from "../../../plugins/retouchPhoto/perspective";

const SEED = 20261205;
const CASES = 300;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

const randomPerspective = (next: () => number): Perspective => ({ vertical: Math.round(next() * 200 - 100), horizontal: Math.round(next() * 200 - 100) });
const near = ([x, y]: readonly [number, number]): [number, number] => [Math.round(x * 1e9) / 1e9 + 0, Math.round(y * 1e9) / 1e9 + 0];

describe("sourceQuad", () => {
  it("is the whole frame with no correction", () => {
    expect(sourceQuad({ vertical: 0, horizontal: 0 })).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    expect(hasPerspective({ vertical: 0, horizontal: 0 })).toBe(false);
  });

  it("pulls in the top corners to widen the top, and the right corners to widen the right", () => {
    const top = sourceQuad({ vertical: 100, horizontal: 0 });
    expect(top[0][0]).toBeGreaterThan(0);
    expect(top[1][0]).toBeLessThan(1);
    expect(top[2]).toEqual([1, 1]);
    const right = sourceQuad({ vertical: 0, horizontal: -100 });
    expect(right[1][1]).toBeGreaterThan(0);
    expect(right[2][1]).toBeLessThan(1);
    expect(right[0]).toEqual([0, 0]);
  });
});

describe(`squareToQuad over ${CASES} generated corrections (seed ${SEED})`, () => {
  const next = lcg(SEED);
  const cases = Array.from({ length: CASES }, () => randomPerspective(next));

  it("takes each corner of the frame to the quad's corner", () => {
    cases.forEach((perspective) => {
      const quad = sourceQuad(perspective);
      const map = squareToQuad(quad);
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].forEach(([u, v], corner) => expect(near(map(u ?? 0, v ?? 0))).toEqual(near(quad[corner] ?? [0, 0])));
    });
  });

  it("keeps straight lines straight", () => {
    const bent = cases.filter((perspective) => {
      const map = squareToQuad(sourceQuad(perspective));
      const [a, b] = [next(), next()];
      const [c, d] = [next(), next()];
      const points = [0, 0.3, 0.7, 1].map((t) => map(a + (c - a) * t, b + (d - b) * t));
      const [[x0, y0], [x1, y1]] = [points[0] ?? [0, 0], points[3] ?? [0, 0]];
      return points.some(([x, y]) => Math.abs((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)) > 1e-9);
    });
    expect(bent).toEqual([]);
  });

  it("only samples inside the photo, so the corrected frame has no blank area", () => {
    const outside = cases.filter((perspective) => {
      const map = squareToQuad(sourceQuad(perspective));
      return Array.from({ length: 121 }, (_unused, index) => map((index % 11) / 10, Math.floor(index / 11) / 10)).some(
        ([x, y]) => x < -1e-9 || x > 1 + 1e-9 || y < -1e-9 || y > 1 + 1e-9,
      );
    });
    expect(outside).toEqual([]);
  });

  // A point of the turned frame, mapped back to the frame before the turn (clockwise for 1).
  const beforeTurn = ([a, b]: readonly [number, number], direction: 1 | -1): [number, number] => (direction === 1 ? [b, 1 - a] : [1 - b, a]);
  const afterTurn = ([u, v]: readonly [number, number], direction: 1 | -1): [number, number] => (direction === 1 ? [1 - v, u] : [v, 1 - u]);

  it.each([1, -1] as const)("turns with the frame (direction %s): the same spot of the photo is corrected the same way", (direction) => {
    const drifted = cases.filter((perspective) => {
      const before = squareToQuad(sourceQuad(perspective));
      const after = squareToQuad(sourceQuad(turnPerspective(perspective, direction)));
      const point: [number, number] = [next(), next()];
      const expected = afterTurn(before(...beforeTurn(point, direction)), direction);
      const actual = after(...point);
      return Math.abs(expected[0] - actual[0]) > 1e-9 || Math.abs(expected[1] - actual[1]) > 1e-9;
    });
    expect(drifted).toEqual([]);
  });
});

describe("turnPixels", () => {
  // A 3 x 2 frame whose red channel numbers the pixels 1..6 in reading order.
  const frame = () => Uint8ClampedArray.from({ length: 6 * 4 }, (_unused, index) => (index % 4 === 0 ? index / 4 + 1 : 255));
  const reds = (data: Uint8ClampedArray) => Array.from({ length: data.length / 4 }, (_unused, pixel) => data[pixel * 4]);

  it.each([
    [0, 3, 2, [1, 2, 3, 4, 5, 6]],
    [90, 2, 3, [4, 1, 5, 2, 6, 3]],
    [180, 3, 2, [6, 5, 4, 3, 2, 1]],
    [270, 2, 3, [3, 6, 2, 5, 1, 4]],
  ] as const)("turns a 3x2 frame by %s degrees clockwise", (rotate, width, height, expected) => {
    const turned = turnPixels(frame(), 3, 2, rotate);
    expect([turned.width, turned.height]).toEqual([width, height]);
    expect(reds(turned.data)).toEqual(expected);
  });
});

describe("correctPerspective", () => {
  const WIDTH = 50;
  const HEIGHT = 40;
  const MARK_X = 10;
  // A dark frame with one bright column, to see where a vertical line goes.
  const column = () => {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    Array.from({ length: WIDTH * HEIGHT }, (_unused, pixel) => data.set([pixel % WIDTH === MARK_X ? 255 : 0, 0, 0, 255], pixel * 4));
    return data;
  };
  const brightestX = (data: Uint8ClampedArray, y: number) => {
    const row = Array.from({ length: WIDTH }, (_unused, x) => data[(y * WIDTH + x) * 4] ?? 0);
    return row.indexOf(Math.max(...row));
  };

  it("leaves the frame as it is with no correction", () => {
    expect(correctPerspective(column(), WIDTH, HEIGHT, { vertical: 0, horizontal: 0 })).toEqual(column());
  });

  it("widening the top moves a line near the left edge further left at the top and leaves it at the bottom", () => {
    const corrected = correctPerspective(column(), WIDTH, HEIGHT, { vertical: 100, horizontal: 0 });
    expect(brightestX(corrected, 0)).toBeLessThan(MARK_X);
    expect(brightestX(corrected, HEIGHT - 1)).toBe(MARK_X);
  });

  it("leaves alpha opaque everywhere, since every pixel samples inside the photo", () => {
    const corrected = correctPerspective(column(), WIDTH, HEIGHT, { vertical: -70, horizontal: 60 });
    expect(Array.from({ length: WIDTH * HEIGHT }, (_unused, pixel) => corrected[pixel * 4 + 3]).every((alpha) => alpha === 255)).toBe(true);
  });
});
