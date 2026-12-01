import type { ToolDefinition } from "gui-chat-protocol";
import { MAX_OBJECTS, MAX_TITLE_LENGTH, MAX_VIEW_BOX } from "./drawing.js";
import {
  FULL_OPACITY,
  FONT_FAMILIES,
  LINE_CAPS,
  LINE_JOINS,
  MAX_DEPTH,
  MAX_NAME_LENGTH,
  MAX_POINTS,
  MAX_SIDES,
  MIN_SIDES,
  OBJECT_KINDS,
  TEXT_ANCHORS,
} from "./objects.js";

export const DRAW_TOOL_NAME = "drawVector";

const COLOUR = "#rrggbb or #rrggbbaa";

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: DRAW_TOOL_NAME,
  description:
    "Show a vector drawing (paths, rectangles, ellipses, lines, polygons and stars, text, groups) on the Canvas, for the user to review, " +
    "adjust and export as SVG or PNG. Each call carries the WHOLE document (absolute, not changes from the last call); omitted values take their defaults.",
  prompt:
    `When the user asks for an icon, a logo, a simple illustration or a diagram, call ${DRAW_TOOL_NAME}. ` +
    "Give every object a short name unique in the drawing and keep it across calls: the user refers to objects by name. " +
    "To revise, call again with the whole document and the same title. When the user sends back a drawing they edited by hand, start from it.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", maxLength: MAX_TITLE_LENGTH, description: "The drawing's name; a call with the same title replaces its card." },
      width: { type: "number", minimum: 1, maximum: MAX_VIEW_BOX, description: "View box width (the drawing's units)." },
      height: { type: "number", minimum: 1, maximum: MAX_VIEW_BOX, description: "View box height." },
      background: { type: "string", description: `${COLOUR}; omit for transparent.` },
      objects: {
        type: "array",
        description:
          `Bottom first. Every object sits at x, y and turns (rotation, degrees clockwise) and scales (scaleX, scaleY) about that point; ` +
          `it has opacity (0..100), visible and locked. rect, ellipse and polygon are centred on x, y; a path's points, a line's ends and a group's ` +
          `children are relative to it. At most ${MAX_OBJECTS} objects in all, groups ${MAX_DEPTH} deep.`,
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: [...OBJECT_KINDS] },
            name: { type: "string", maxLength: MAX_NAME_LENGTH },
            x: { type: "number" },
            y: { type: "number" },
            rotation: { type: "number" },
            scaleX: { type: "number" },
            scaleY: { type: "number" },
            opacity: { type: "number", minimum: 0, maximum: FULL_OPACITY },
            visible: { type: "boolean" },
            locked: { type: "boolean", description: "Held still on the card; keep what the user set." },
            fill: { type: "string", description: `${COLOUR}, or null for none.` },
            stroke: {
              type: "object",
              properties: {
                colour: { type: "string" },
                width: { type: "number" },
                dash: { type: "array", items: { type: "number" } },
                cap: { type: "string", enum: [...LINE_CAPS] },
                join: { type: "string", enum: [...LINE_JOINS] },
              },
              description: "An outline, or null for none (a colour string alone is also accepted).",
            },
            points: {
              type: "array",
              maxItems: MAX_POINTS,
              items: {
                type: "object",
                properties: { x: { type: "number" }, y: { type: "number" }, in: { type: "object" }, out: { type: "object" } },
                required: ["x", "y"],
              },
              description: "path: [{x, y, in?, out?}], in / out are curve handles as offsets from the point.",
            },
            closed: { type: "boolean", description: "path: join the last point to the first." },
            width: { type: "number", description: "rect" },
            height: { type: "number", description: "rect" },
            radius: { type: "number", description: "rect: corner radius; polygon: centre to corner." },
            rx: { type: "number", description: "ellipse" },
            ry: { type: "number", description: "ellipse" },
            x1: { type: "number", description: "line (also y1, x2, y2)" },
            sides: { type: "number", minimum: MIN_SIDES, maximum: MAX_SIDES, description: "polygon" },
            inner: { type: "number", minimum: 0, maximum: 1, description: "polygon: makes a star; inner corners at this share of the radius." },
            text: { type: "string", description: "text: \\n breaks a line; x, y is the first line's baseline." },
            font: { type: "string", enum: [...FONT_FAMILIES] },
            size: { type: "number", description: "text: font size." },
            weight: { type: "number", description: "text: 400 regular, 700 bold." },
            align: { type: "string", enum: [...TEXT_ANCHORS], description: "text: which end of the line is at x." },
            children: { type: "array", items: { type: "object" }, description: "group: its objects, bottom first, each as above." },
          },
          required: ["kind", "name"],
        },
      },
      note: { type: "string", description: "One line on what the drawing is for, shown on the card." },
    },
    required: ["objects"],
  },
};
