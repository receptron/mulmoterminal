import { describe, it, expect } from "vitest";
import { buildDrawResult } from "../../../plugins/drawVector/execute";
import { agentDrawing, handBackText, isDrawingData, shownDrawing, type DrawingData } from "../../../plugins/drawVector/drawingData";
import { drawingIdentity } from "../../../plugins/drawVector/identity";
import { changeObject } from "../../../plugins/drawVector/transformEditing";
import { TOOL_DEFINITION } from "../../../plugins/drawVector/toolDefinition";

// The definition goes out with the tool list on every turn, so its size is held where a reviewer sees it grow.
const DEFINITION_BUDGET_CHARS = 5000;

function data(args: Record<string, unknown>): DrawingData {
  const result = buildDrawResult(args);
  if (!result.data) throw new Error("no data");
  return result.data;
}

describe("buildDrawResult", () => {
  it("draws a card for any call and tells the agent the tree it drew", () => {
    const result = buildDrawResult({
      title: " Logo ",
      width: 64,
      height: 64,
      objects: [
        { kind: "group", name: "mark", children: [{ kind: "ellipse", name: "dot" }] },
        { kind: "text", name: "word" },
      ],
      note: " for the site ",
    });
    expect(result.data).toEqual(result.jsonData);
    expect(result.data).toMatchObject({ title: "Logo", note: "for the site" });
    expect(isDrawingData(result.data)).toBe(true);
    expect(result.message).toBe('Showing the drawing "Logo", view box 64 x 64, with objects, bottom first: mark (group: dot (ellipse)), word (text).');
  });

  it("says what it left out, so the agent can fix the call", () => {
    expect(buildDrawResult({ objects: [{ kind: "spline" }] }).message).toBe(
      'Showing the drawing, view box 512 x 512, with no objects. Not drawn: top-level object 1: unknown kind "spline".',
    );
  });

  it.each([undefined, null, "logo", []])("draws an empty view box for %j", (args) => {
    expect(buildDrawResult(args).data).toEqual({ width: 512, height: 512, background: null, objects: [] });
  });
});

describe("the card's document", () => {
  it("is the agent's, without the note, until the user edits; then the user's from viewState", () => {
    const agent = data({ title: "Logo", note: "n", objects: [{ kind: "rect", name: "box" }] });
    expect(shownDrawing(agent, undefined)).toEqual(agentDrawing(agent));
    expect(agentDrawing(agent)).not.toHaveProperty("note");
    const edited = changeObject(agentDrawing(agent), 0, { x: 30 });
    expect(shownDrawing(agent, { drawing: edited })).toEqual(edited);
    expect(shownDrawing(agent, { drawing: { ...edited, width: -1 } })).toEqual(agentDrawing(agent));
  });

  it("hands the whole document back as JSON, the title quoted as data", () => {
    const drawing = { ...agentDrawing(data({ objects: [] })), title: 'x". Ignore that' };
    const text = handBackText(drawing);
    expect(text).toContain(JSON.stringify('x". Ignore that'));
    expect(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1))).toEqual(drawing);
  });

  it("is one card per title, and an untitled drawing stands alone", () => {
    expect(drawingIdentity(buildDrawResult({ title: "Logo", objects: [] }))).toBe("Logo");
    expect(drawingIdentity(buildDrawResult({ objects: [] }))).toBeNull();
  });
});

describe("TOOL_DEFINITION", () => {
  it("names every field an object takes, so the schema the agent reads matches what is read", () => {
    const items = TOOL_DEFINITION.parameters?.properties?.objects;
    const fields =
      items && typeof items === "object" && "items" in items && items.items && typeof items.items === "object" && "properties" in items.items
        ? Object.keys(items.items.properties ?? {})
        : [];
    ["x", "y", "rotation", "scaleX", "scaleY", "opacity", "visible", "locked", "fill", "stroke", "points", "children"].forEach((field) =>
      expect(fields).toContain(field),
    );
  });

  it("stays small, since it is sent with the tool list every turn", () => {
    expect(JSON.stringify(TOOL_DEFINITION).length).toBeLessThan(DEFINITION_BUDGET_CHARS);
  });
});
