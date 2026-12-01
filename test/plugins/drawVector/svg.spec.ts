import { describe, it, expect } from "vitest";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { escapeXml, formatNumber, pathData, polygonPoints, toSvg } from "../../../plugins/drawVector/svg";

const CLOSE = 9;
const svgOf = (objects: unknown[], extra: Record<string, unknown> = {}) => toSvg(readDrawing({ width: 200, height: 100, objects, ...extra }).drawing);

describe("toSvg", () => {
  it("writes a standalone SVG of the view box, with the background first", () => {
    expect(svgOf([], { background: "#fff" })).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#ffffff"/></svg>',
    );
  });

  it("places each object by moving, turning and scaling it about its point, and leaves out what changes nothing", () => {
    expect(svgOf([{ kind: "rect", width: 20, height: 10, x: 50, y: 40, rotation: 30, scaleX: 2 }])).toContain(
      '<rect transform="translate(50 40) rotate(30) scale(2 1)" x="-10" y="-5" width="20" height="10" fill="#000000" stroke="none"/>',
    );
    expect(svgOf([{ kind: "ellipse", rx: 5, ry: 3 }])).toContain('<ellipse rx="5" ry="3" fill="#000000" stroke="none"/>');
  });

  it("writes opacity, dashes, caps and joins only when they differ from the default", () => {
    const svg = svgOf([{ kind: "line", opacity: 40, stroke: { colour: "#f00", width: 3, dash: [4, 2], cap: "round", join: "bevel" } }]);
    expect(svg).toContain('opacity="0.4"');
    expect(svg).toContain('stroke="#ff0000" stroke-width="3" stroke-dasharray="4 2" stroke-linecap="round" stroke-linejoin="bevel"');
    expect(svgOf([{ kind: "line" }])).not.toContain("stroke-linecap");
  });

  it("leaves out a hidden object, and everything in a hidden group", () => {
    const svg = svgOf([
      { kind: "rect", name: "shown" },
      { kind: "group", visible: false, children: [{ kind: "ellipse" }] },
      { kind: "rect", visible: false },
    ]);
    expect(svg.match(/<rect/g)).toHaveLength(1);
    expect(svg).not.toContain("<ellipse");
    expect(svg).not.toContain("<g");
  });

  it("nests a group's children inside it", () => {
    expect(svgOf([{ kind: "group", x: 10, children: [{ kind: "ellipse", rx: 1, ry: 1 }] }])).toContain('<g transform="translate(10 0)"><ellipse rx="1" ry="1"');
  });

  it("writes text a line per tspan, escaped, so nothing in it becomes markup", () => {
    const svg = svgOf([{ kind: "text", text: 'one</text><script>alert("x")</script>\ntwo & three', size: 10, align: "middle" }]);
    expect(svg).not.toContain("<script");
    expect(svg).toContain('<tspan x="0">one&lt;/text&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</tspan>');
    expect(svg).toContain('<tspan x="0" dy="12">two &amp; three</tspan>');
    expect(svg).toContain('text-anchor="middle"');
  });

  it("keeps a title or name out of the markup altogether", () => {
    expect(svgOf([{ kind: "rect", name: "<b>" }], { title: "<i>" })).not.toMatch(/<[bi]>/);
  });
});

describe("pathData", () => {
  it("draws lines between points without handles and curves where a handle is", () => {
    expect(
      pathData(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        false,
      ),
    ).toBe("M 0 0 L 10 0");
    expect(
      pathData(
        [
          { x: 0, y: 0, out: { x: 5, y: 0 } },
          { x: 10, y: 10, in: { x: 0, y: -5 } },
        ],
        false,
      ),
    ).toBe("M 0 0 C 5 0 10 5 10 10");
  });

  it("closes a closed path back to the first point, curving if a handle says so", () => {
    expect(
      pathData(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        true,
      ),
    ).toBe("M 0 0 L 10 0 L 10 10 L 0 0 Z");
    expect(
      pathData(
        [
          { x: 0, y: 0, in: { x: -5, y: 0 } },
          { x: 10, y: 0 },
        ],
        true,
      ),
    ).toBe("M 0 0 L 10 0 C 10 0 -5 0 0 0 Z");
    expect(pathData([], true)).toBe("");
    expect(pathData([{ x: 1, y: 2 }], true)).toBe("M 1 2");
  });
});

describe("polygonPoints", () => {
  it("puts the first corner straight up, the rest evenly round, and a star's inner corners between them", () => {
    const square = polygonPoints({ sides: 4, radius: 10 });
    expect(square).toHaveLength(4);
    expect(square[0]?.x).toBeCloseTo(0, CLOSE);
    expect(square[0]?.y).toBeCloseTo(-10, CLOSE);
    expect(square[1]?.x).toBeCloseTo(10, CLOSE);
    const star = polygonPoints({ sides: 5, radius: 10, inner: 0.5 });
    expect(star).toHaveLength(10);
    expect(Math.hypot(star[1]?.x ?? 0, star[1]?.y ?? 0)).toBeCloseTo(5, CLOSE);
  });
});

describe("formatNumber and escapeXml", () => {
  it("rounds to three places and never writes -0", () => {
    expect(formatNumber(1 / 3)).toBe("0.333");
    expect(formatNumber(-0.0001)).toBe("0");
  });

  it("escapes the five characters markup reads", () => {
    expect(escapeXml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&apos;y&apos;&gt;&amp;&lt;/a&gt;");
  });
});
