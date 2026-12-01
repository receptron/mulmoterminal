import type { ToolDefinition } from "gui-chat-protocol";
import { DRAW_TOOL_NAME } from "../drawVector/toolDefinition.js";
import { MAX_TITLE_LENGTH, MAX_VIEW_BOX } from "../drawVector/drawing.js";
import { ANIMATED_PROPERTIES, EASINGS, MAX_DURATION_S, MAX_KEYFRAMES, MIN_DURATION_S } from "./animation.js";

export const ANIMATE_TOOL_NAME = "animateVector";

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: ANIMATE_TOOL_NAME,
  description:
    `Show an animated vector drawing on the Canvas, playing, for the user to review and save as an animated SVG. The drawing is exactly ${DRAW_TOOL_NAME}'s; ` +
    "tracks of keyframes move its objects over time. Each call carries the WHOLE document (absolute).",
  prompt:
    `When the user asks for an animation, a moving logo or icon, or motion graphics, call ${ANIMATE_TOOL_NAME}. ` +
    "Name every object and animate it by that name; keep the names across calls. To revise, call again with the whole document and the same title.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", maxLength: MAX_TITLE_LENGTH, description: "A call with the same title replaces its card." },
      width: { type: "number", minimum: 1, maximum: MAX_VIEW_BOX },
      height: { type: "number", minimum: 1, maximum: MAX_VIEW_BOX },
      background: { type: "string", description: "#rrggbb; omit for transparent." },
      objects: {
        type: "array",
        items: { type: "object" },
        description: `Exactly as ${DRAW_TOOL_NAME} takes them, bottom first. Their own x, y, rotation, scale and opacity stay for any property no keyframe sets.`,
      },
      duration: { type: "number", minimum: MIN_DURATION_S, maximum: MAX_DURATION_S, description: "Seconds (default 3)." },
      loop: { type: "boolean", description: "Play again from the start (default true)." },
      tracks: {
        type: "array",
        description:
          `One per animated object. Between keyframes a property moves with the earlier keyframe's easing; before the first and after the last it holds. ` +
          `A keyframe sets any of ${ANIMATED_PROPERTIES.join(", ")} (rotation in degrees, not wrapped, so 0 to 360 turns once; opacity 0..100).`,
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "The object's name." },
            keyframes: {
              type: "array",
              maxItems: MAX_KEYFRAMES,
              items: {
                type: "object",
                properties: {
                  t: { type: "number", description: "Seconds from the start." },
                  easing: { type: "string", enum: [...EASINGS] },
                  ...Object.fromEntries(ANIMATED_PROPERTIES.map((property) => [property, { type: "number" }])),
                },
                required: ["t"],
              },
            },
          },
          required: ["name", "keyframes"],
        },
      },
      note: { type: "string", description: "One line on what the animation is for, shown on the card." },
    },
    required: ["objects", "tracks"],
  },
};
