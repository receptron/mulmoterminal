import { describe, it, expect } from "vitest";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { buildRetouchResult } from "../../../plugins/retouchPhoto/execute";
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

  it.each(["/p/a.jpg", "/p/a.JPEG", "~/p/a.png", "C:\\p\\a.webp", "/p/a.avif", "/p/a.gif", "/p/a.bmp"])("accepts %s", (imagePath) => {
    const result = buildRetouchResult({ imagePath, adjustments: {} });
    expect(result.data?.imagePath).toBe(imagePath);
  });

  it("returns the clamped values to both the card and the agent", () => {
    const result = buildRetouchResult({ imagePath: " /p/a.jpg ", adjustments: { exposure: 9, contrast: 20, sharpen: 4 } });
    const expected = { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 3, contrast: 20 }, geometry: { straighten: 0 } };
    expect(result.data).toEqual(expected);
    expect(result.jsonData).toEqual(expected);
    expect(isRetouchData(result.data)).toBe(true);
    expect(result.message).toBe("Showing /p/a.jpg with exposure 3, contrast 20.");
  });

  it("straightens, clamped, and says by how much", () => {
    const result = buildRetouchResult({ imagePath: "/p/a.jpg", adjustments: { contrast: 5 }, geometry: { straighten: -60 } });
    expect(result.data?.geometry).toEqual({ straighten: -45 });
    expect(result.jsonData?.geometry).toEqual({ straighten: -45 });
    expect(result.message).toBe("Showing /p/a.jpg with contrast 5, straighten -45 degrees.");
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
  it("offers every adjustment and requires the path and the values", () => {
    const adjustments = TOOL_DEFINITION.parameters?.properties.adjustments;
    expect(Object.keys(adjustments && "properties" in adjustments && adjustments.properties ? adjustments.properties : {}).sort()).toEqual(
      Object.keys(NEUTRAL_ADJUSTMENTS).sort(),
    );
    expect(TOOL_DEFINITION.parameters?.required).toEqual(["imagePath", "adjustments"]);
  });

  it("offers straightening and tells the agent which way the sign turns", () => {
    const geometry = TOOL_DEFINITION.parameters?.properties.geometry;
    expect(Object.keys(geometry && "properties" in geometry && geometry.properties ? geometry.properties : {})).toEqual(["straighten"]);
    expect(TOOL_DEFINITION.prompt).toMatch(/positive turns the picture clockwise/);
    expect(TOOL_DEFINITION.prompt).toMatch(/DOWN to the right needs a NEGATIVE/);
  });
});
