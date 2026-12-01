import type { ToolDefinition } from "gui-chat-protocol";
import { MASKABLE } from "../retouchPhoto/masks.js";
import { DEFAULT_CANVAS_PX, MAX_CANVAS_PX, MAX_LAYERS, MAX_TITLE_LENGTH } from "./composition.js";
import {
  BLEND_MODES,
  DEFAULT_FONT_SIZE_PX,
  DEFAULT_STROKE_PX,
  FONT_FAMILIES,
  FULL_OPACITY,
  GRADIENTS,
  IMAGE_FITS,
  LAYER_KINDS,
  MAX_NAME_LENGTH,
  MAX_WEIGHT,
  MIN_WEIGHT,
  SHAPES,
  TEXT_ALIGNS,
} from "./layers.js";

export const COMPOSE_TOOL_NAME = "composeLayers";

const COLOUR = "#rrggbb or #rrggbbaa";

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: COMPOSE_TOOL_NAME,
  description:
    "Show an image built from layers (photos, text, shapes, solid and gradient fills) on the Canvas, for the user to review and export as PNG or JPEG. " +
    "Each call carries the WHOLE document (absolute, not changes from the last call); omitted values take their defaults.",
  prompt:
    `When the user asks for a poster, banner, cover, card or any picture laid out from parts, call ${COMPOSE_TOOL_NAME}. ` +
    "Give every layer a short name and keep it across calls: the user refers to layers by name. To revise, call again with the whole document and the same title. When the user sends back a document they arranged by hand, start from it.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", maxLength: MAX_TITLE_LENGTH, description: "The document's name; a call with the same title replaces its card." },
      width: { type: "number", minimum: 1, maximum: MAX_CANVAS_PX, description: `Canvas width in px (default ${DEFAULT_CANVAS_PX}).` },
      height: { type: "number", minimum: 1, maximum: MAX_CANVAS_PX, description: `Canvas height in px (default ${DEFAULT_CANVAS_PX}).` },
      background: { type: "string", description: `Canvas colour, ${COLOUR}; omit for transparent.` },
      layers: {
        type: "array",
        maxItems: MAX_LAYERS,
        description:
          `Bottom first: the last layer is drawn on top. Every layer has a box x, y, width, height in canvas px (omitted: the whole canvas), ` +
          `rotation (degrees clockwise about the box's centre), opacity (0..${FULL_OPACITY}, default ${FULL_OPACITY}) and visible (default true).`,
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: [...LAYER_KINDS] },
            name: { type: "string", maxLength: MAX_NAME_LENGTH },
            x: { type: "number" },
            y: { type: "number" },
            width: { type: "number" },
            height: { type: "number" },
            rotation: { type: "number" },
            opacity: { type: "number", minimum: 0, maximum: FULL_OPACITY },
            visible: { type: "boolean" },
            locked: { type: "boolean", description: "Held still on the card; keep what the user set." },
            blend: { type: "string", enum: [...BLEND_MODES], description: "How it mixes with the layers under it (default normal)." },
            path: { type: "string", description: "image: absolute path of a photo (JPEG, PNG, WebP, AVIF, GIF, BMP)." },
            fit: { type: "string", enum: [...IMAGE_FITS], description: "image: how it fills the box (default cover)." },
            crop: { type: "object", description: "image: {x, y, width, height} in fractions of the photo; omit for all of it." },
            adjustments: {
              type: "object",
              description: `image: its own light and colour, with retouchPhoto's ranges: any of ${MASKABLE.join(", ")}. Omitted is 0.`,
            },
            text: { type: "string", description: "text: the words; \\n breaks a line, and lines wrap at the box width." },
            font: { type: "string", enum: [...FONT_FAMILIES] },
            size: { type: "number", description: `text: font size in px (default ${DEFAULT_FONT_SIZE_PX}).` },
            weight: { type: "number", minimum: MIN_WEIGHT, maximum: MAX_WEIGHT, description: "text: 400 regular, 700 bold." },
            align: { type: "string", enum: [...TEXT_ALIGNS] },
            colour: { type: "string", description: `text, fill: ${COLOUR}.` },
            shape: { type: "string", enum: [...SHAPES], description: "shape: a line runs across the box's width at its middle." },
            fill: { type: "string", description: `shape: inside colour, ${COLOUR}; omit for none.` },
            stroke: { type: "string", description: `shape: outline colour, ${COLOUR}; omit for none.` },
            strokeWidth: { type: "number", description: `shape: outline width in px (default ${DEFAULT_STROKE_PX}).` },
            cornerRadius: { type: "number", description: "shape: rectangle corner radius in px." },
            gradient: {
              type: "object",
              properties: {
                kind: { type: "string", enum: [...GRADIENTS] },
                from: { type: "string" },
                to: { type: "string" },
                angle: { type: "number" },
              },
              required: ["from", "to"],
              description:
                "fill: instead of colour. linear: from -> to along angle (degrees clockwise from left-to-right); radial: from at the centre -> to at the corners.",
            },
          },
          required: ["kind"],
        },
      },
      note: { type: "string", description: "One line on what the composition is for, shown on the card." },
    },
    required: ["layers"],
  },
};
