import { describe, it, expect } from "vitest";
import { buildComposeResult } from "../../../plugins/composeLayers/execute";
import { isCompositionData } from "../../../plugins/composeLayers/compositionData";
import { TOOL_DEFINITION } from "../../../plugins/composeLayers/toolDefinition";

// The definition goes out with the tool list on every turn, so its size is held where a reviewer sees it grow.
const DEFINITION_BUDGET_CHARS = 5000;

describe("buildComposeResult", () => {
  it("draws a card for any call, and gives the agent the document as drawn", () => {
    const result = buildComposeResult({
      title: " Sale ",
      width: 600,
      height: 400,
      layers: [
        { kind: "fill", colour: "#fff" },
        { kind: "text", name: "headline", text: "50%" },
      ],
      note: " A banner ",
    });
    expect(result.data).toEqual(result.jsonData);
    expect(result.data).toMatchObject({ title: "Sale", width: 600, height: 400, note: "A banner" });
    expect(isCompositionData(result.data)).toBe(true);
    expect(result.title).toBe("Sale");
    expect(result.message).toBe('Showing the composition "Sale", 600 x 400 px, with 2 layers, bottom first: fill (fill), headline (text).');
  });

  it("says what it left out, so the agent can fix the call", () => {
    const result = buildComposeResult({ layers: [{ kind: "image", path: "photo.jpg" }] });
    expect(result.message).toMatch(/^Showing the composition, 1080 x 1080 px, with no layers\. Not drawn: layer 1 dropped: `path` must be absolute/);
    expect(result.title).toBe("Composition");
  });

  it.each([undefined, null, "poster", []])("draws an empty canvas for %j", (args) => {
    expect(buildComposeResult(args).data).toEqual({ width: 1080, height: 1080, background: null, layers: [] });
  });

  it("drops a blank note", () => {
    expect(buildComposeResult({ layers: [], note: "  " }).data).not.toHaveProperty("note");
  });
});

describe("isCompositionData", () => {
  it("accepts a note beside the document and refuses one of another type", () => {
    const data = buildComposeResult({ layers: [] }).data;
    expect(isCompositionData({ ...data, note: "n" })).toBe(true);
    expect(isCompositionData({ ...data, note: 3 })).toBe(false);
    expect(isCompositionData(null)).toBe(false);
  });
});

describe("TOOL_DEFINITION", () => {
  it("stays small, since it is sent with the tool list every turn", () => {
    expect(JSON.stringify(TOOL_DEFINITION).length).toBeLessThan(DEFINITION_BUDGET_CHARS);
  });
});
