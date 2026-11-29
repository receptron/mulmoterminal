import type { ToolDefinition } from "gui-chat-protocol";
import { ADJUSTMENT_SPECS } from "./adjustments";
import { GEOMETRY_SPECS } from "./geometry";

export const RETOUCH_TOOL_NAME = "retouchPhoto";

type SliderSpec = { name: string; label: string; min: number; max: number; unit: string };

const sliderProperties = (specs: readonly SliderSpec[]) =>
  Object.fromEntries(
    specs.map((spec) => [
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
    "Show a photo on the Canvas with tone and colour adjustments and straightening applied, for the user to review, fine-tune with sliders and save. " +
    "The original file is never modified. Each call carries the WHOLE set of values (absolute, not changes from the last call); an omitted value is 0.",
  prompt:
    `When the user asks to retouch, correct or adjust a photo, look at the image yourself first (read the file), decide the values, and call ${RETOUCH_TOOL_NAME} ` +
    "with its absolute path. " +
    "If the horizon or a vertical edge is tilted, set geometry.straighten: positive turns the picture clockwise, so a horizon that " +
    "runs DOWN to the right needs a NEGATIVE value, one that runs UP to the right a positive one. Say in `note` the tilt you measured " +
    "(for example 'horizon tilted 2.5 degrees down to the right'). To revise, call again with the full set of values. When the user sends back values they set by hand, start from those.",
  parameters: {
    type: "object",
    properties: {
      imagePath: { type: "string", description: "Absolute path of the photo (JPEG, PNG, WebP, AVIF, GIF or BMP). `~/` is allowed." },
      adjustments: { type: "object", properties: sliderProperties(ADJUSTMENT_SPECS), description: "The adjustment values. Omitted ones are 0." },
      geometry: {
        type: "object",
        properties: sliderProperties(GEOMETRY_SPECS),
        description:
          "Straightening. The photo is enlarged just enough that the frame shows no blank corner (its edges are trimmed), keeping its size and aspect ratio. Omitted is 0.",
      },
      note: { type: "string", description: "One line on what the adjustments are meant to achieve, shown on the card." },
    },
    required: ["imagePath", "adjustments"],
  },
};
