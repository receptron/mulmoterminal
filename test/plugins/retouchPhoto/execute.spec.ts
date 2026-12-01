import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { MIN_CROP_FRACTION } from "../../../plugins/retouchPhoto/crop";
import { FILTER_NAMES } from "../../../plugins/retouchPhoto/filters";
import { buildRetouchResult } from "../../../plugins/retouchPhoto/execute";
import { MAX_PATH_LENGTH } from "../../../plugins/retouchPhoto/imagePath";
import { TOOL_DEFINITION } from "../../../plugins/retouchPhoto/toolDefinition";
import { isRetouchData } from "../../../plugins/retouchPhoto/retouchData";

describe("buildRetouchResult", () => {
  it.each([undefined, null, "a.jpg", [], {}, { imagePath: "" }, { imagePath: "   " }, { imagePath: 3 }])("refuses %j without drawing a card", (args) => {
    const result = buildRetouchResult(args);
    expect(result.data).toBeUndefined();
    expect(result.message).toMatch(/imagePath/);
  });

  it.each(["photo.jpg", "./photo.jpg", "photos/photo.jpg", "~photo.jpg"])("refuses the relative path %s", (imagePath) => {
    const result = buildRetouchResult({ imagePath, adjustments: {} });
    expect(result.data).toBeUndefined();
    expect(result.message).toMatch(/absolute/);
  });

  it.each(["/p/a.svg", "/p/a.ico", "/p/a.pdf", "/p/a.txt", "/p/a", "/p/a.heic"])("refuses %s, which is not a photo the Canvas can decode", (imagePath) => {
    const result = buildRetouchResult({ imagePath, adjustments: {} });
    expect(result.data).toBeUndefined();
    expect(result.message).toMatch(/Not a photo/);
  });

  it("refuses a path longer than any file system opens, and accepts one at the limit", () => {
    const atLimit = `/${"p".repeat(MAX_PATH_LENGTH - "/.jpg".length)}.jpg`;
    expect(buildRetouchResult({ imagePath: atLimit, adjustments: {} }).data?.imagePath).toBe(atLimit);
    const tooLong = `/p${atLimit}`;
    expect(buildRetouchResult({ imagePath: tooLong, adjustments: {} }).message).toMatch(/longer than/);
  });

  it.each(["/p/a.jpg", "/p/a.JPEG", "~/p/a.png", "C:\\p\\a.webp", "/p/a.avif", "/p/a.gif", "/p/a.bmp"])("accepts %s", (imagePath) => {
    const result = buildRetouchResult({ imagePath, adjustments: {} });
    expect(result.data?.imagePath).toBe(imagePath);
  });

  it("returns the clamped values to both the card and the agent", () => {
    const result = buildRetouchResult({ imagePath: " /p/a.jpg ", adjustments: { exposure: 9, contrast: 20, sharpen: 4 } });
    const expected = { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 3, contrast: 20 }, geometry: NEUTRAL_GEOMETRY };
    expect(result.data).toEqual(expected);
    expect(result.jsonData).toEqual(expected);
    expect(isRetouchData(result.data)).toBe(true);
    expect(result.message).toBe("Showing /p/a.jpg with exposure 3, contrast 20.");
  });

  it("straightens, clamped, and says by how much", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", adjustments: { contrast: 5 }, geometry: { straighten: -60 } });
    expect(result.data?.geometry).toEqual({ ...NEUTRAL_GEOMETRY, straighten: -45 });
    expect(result.jsonData?.geometry).toEqual({ ...NEUTRAL_GEOMETRY, straighten: -45 });
    expect(result.message).toBe("Showing /p/a.jpg with contrast 5, straighten -45 degrees.");
  });

  it("turns and flips, normalized, and says so in the order they are applied", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", geometry: { rotate: -90, straighten: 2, flipHorizontal: true, flipVertical: "yes" } });
    expect(result.data?.geometry).toEqual({ ...NEUTRAL_GEOMETRY, straighten: 2, rotate: 270, flipHorizontal: true });
    expect(result.message).toBe("Showing /p/a.jpg with rotate 270 degrees clockwise, straighten 2 degrees, flipped horizontally.");
  });

  it("crops, clamped into the frame, and says what it kept", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", geometry: { crop: { x: 0.9, y: 0, width: 0.5, height: 1 } } });
    expect(result.data?.geometry?.crop).toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(result.message).toBe("Showing /p/a.jpg with crop 50% x 100% from 50%, 0%.");
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", geometry: { crop: "square" } }).data?.geometry?.crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it("lays a filter over the adjustments, normalized, and names it first", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", adjustments: { contrast: 5 }, filter: { name: "film", intensity: 140 } });
    expect(result.data?.filter).toEqual({ name: "film", intensity: 100 });
    expect(result.jsonData?.filter).toEqual({ name: "film", intensity: 100 });
    expect(result.message).toBe("Showing /p/a.jpg with filter film at 100%, contrast 5.");
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", filter: { name: "sepia" } }).data).not.toHaveProperty("filter");
  });

  it("names a perspective correction in the message, in the order it is applied", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", geometry: { rotate: 90, perspectiveVertical: 50, perspectiveHorizontal: -20, straighten: 1 } });
    expect(result.message).toBe(
      "Showing /p/a.jpg with rotate 90 degrees clockwise, vertical perspective 50, horizontal perspective -20, straighten 1 degrees.",
    );
  });

  it("tells the agent where the perspective sits among the geometry", () => {
    const geometry = TOOL_DEFINITION.parameters?.properties.geometry;
    expect(geometry?.description).toContain("Rotation, perspective, straightening, flips and crop, applied in that order");
    expect(TOOL_DEFINITION.prompt).toContain("perspectiveVertical");
    expect(TOOL_DEFINITION.prompt).toContain("When asked to auto-adjust, decide every value yourself");
    expect(TOOL_DEFINITION.prompt).toContain("judged on the photo after the rotation and any perspective correction");
  });

  it("keeps the agent's masks, normalized, and names them in the message", () => {
    const result = buildRetouchResult({
      imagePath: "/p/a.jpg",
      masks: [
        { name: "sky", shape: { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.6 }, adjustments: { exposure: -0.7, grain: 40 } },
        { name: "broken", shape: { kind: "blob" }, adjustments: {} },
      ],
    });
    expect(result.data?.masks).toEqual([{ name: "sky", shape: { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.6 }, adjustments: { exposure: -0.7 } }]);
    expect(result.jsonData?.masks).toEqual(result.data?.masks);
    expect(result.message).toBe("Showing /p/a.jpg with masks sky.");
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", masks: "sky" }).data).not.toHaveProperty("masks");
  });

  it("keeps a brush the agent passes back unchanged, and offers the kind in the schema", () => {
    const brush = { kind: "brush", columns: 2, rows: 1, alpha: "0x1,255x1" };
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", masks: [{ name: "face", shape: brush, adjustments: { exposure: 1 } }] });
    expect(result.data?.masks).toEqual([{ name: "face", shape: brush, adjustments: { exposure: 1 } }]);
    expect(JSON.stringify(TOOL_DEFINITION.parameters)).toContain('"enum":["linear","radial","brush"]');
  });

  it("says when nothing was adjusted", () => {
    expect(buildRetouchResult({ imagePath: "/p/a.jpg" }).message).toBe("Showing /p/a.jpg with no changes.");
  });

  it("keeps a note only when it says something", () => {
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", note: "  warmer  " }).data?.note).toBe("warmer");
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", note: "  " }).data).not.toHaveProperty("note");
    expect(buildRetouchResult({ imagePath: "/p/a.jpg", note: 5 }).data).not.toHaveProperty("note");
  });
});

describe("TOOL_DEFINITION", () => {
  it("gives every adjustment its range in minimum and maximum, the only place the agent reads it", () => {
    const adjustments = TOOL_DEFINITION.parameters?.properties.adjustments;
    const properties = adjustments && "properties" in adjustments && adjustments.properties ? adjustments.properties : {};
    ADJUSTMENT_SPECS.forEach((spec) => {
      expect(properties[spec.name], spec.name).toMatchObject({ type: "number", minimum: spec.min, maximum: spec.max });
    });
  });

  it("offers every adjustment and requires the path and the values", () => {
    const adjustments = TOOL_DEFINITION.parameters?.properties.adjustments;
    expect(Object.keys(adjustments && "properties" in adjustments && adjustments.properties ? adjustments.properties : {}).sort()).toEqual(
      Object.keys(NEUTRAL_ADJUSTMENTS).sort(),
    );
    expect(TOOL_DEFINITION.parameters?.required).toEqual(["imagePath", "adjustments"]);
  });

  it("offers straightening, quarter turns and flips, and tells the agent which way the sign turns", () => {
    const geometry = TOOL_DEFINITION.parameters?.properties.geometry;
    expect(Object.keys(geometry && "properties" in geometry && geometry.properties ? geometry.properties : {})).toEqual([
      "straighten",
      "perspectiveVertical",
      "perspectiveHorizontal",
      "rotate",
      "flipHorizontal",
      "flipVertical",
      "crop",
    ]);
    const rotate = geometry && "properties" in geometry && geometry.properties ? geometry.properties.rotate : undefined;
    expect(rotate).toMatchObject({ type: "number", minimum: 0, maximum: 270, multipleOf: 90 });
    const filter = TOOL_DEFINITION.parameters?.properties.filter;
    const filterName = filter && "properties" in filter && filter.properties ? filter.properties.name : undefined;
    expect(filterName?.enum).toEqual([...FILTER_NAMES]);
    const crop = geometry && "properties" in geometry && geometry.properties ? geometry.properties.crop : undefined;
    const cropFields = crop && "properties" in crop && crop.properties ? crop.properties : {};
    expect(cropFields).toMatchObject({
      x: { minimum: 0, maximum: 1 },
      y: { minimum: 0, maximum: 1 },
      width: { minimum: MIN_CROP_FRACTION, maximum: 1 },
      height: { minimum: MIN_CROP_FRACTION, maximum: 1 },
    });
    expect(TOOL_DEFINITION.prompt).toMatch(/positive turns the picture clockwise/);
    expect(TOOL_DEFINITION.prompt).toMatch(/DOWN to the right needs a NEGATIVE/);
  });
});
