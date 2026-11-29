import type { ToolDefinition } from "gui-chat-protocol";
import { ADJUSTMENT_SPECS } from "./adjustments";

export const RETOUCH_TOOL_NAME = "retouchPhoto";

const adjustmentProperties = Object.fromEntries(
  ADJUSTMENT_SPECS.map((spec) => [
    spec.name,
    {
      type: "number",
      minimum: spec.min,
      maximum: spec.max,
      description: [`${spec.label}, ${spec.min}..${spec.max}`, spec.unit, "(0 is unchanged)"].filter(Boolean).join(" "),
    },
  ]),
);

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: RETOUCH_TOOL_NAME,
  description:
    "Show a photo on the Canvas with tone and colour adjustments applied, for the user to review, fine-tune with sliders and save. " +
    "The original file is never modified. Each call carries the WHOLE set of values (absolute, not changes from the last call); an omitted value is 0.",
  prompt:
    `When the user asks to retouch, correct or adjust a photo, look at the image yourself first (read the file), decide the values, and call ${RETOUCH_TOOL_NAME} ` +
    "with its absolute path. To revise, call again with the full set of values. When the user sends back values they set by hand, start from those.",
  parameters: {
    type: "object",
    properties: {
      imagePath: { type: "string", description: "Absolute path of the photo (JPEG, PNG, WebP, AVIF, GIF or BMP). `~/` is allowed." },
      adjustments: { type: "object", properties: adjustmentProperties, description: "The adjustment values. Omitted ones are 0." },
      note: { type: "string", description: "One line on what the adjustments are meant to achieve, shown on the card." },
    },
    required: ["imagePath", "adjustments"],
  },
};
