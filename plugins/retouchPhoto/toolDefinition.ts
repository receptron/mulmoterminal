import type { ToolDefinition } from "gui-chat-protocol";
import { ADJUSTMENT_SPECS } from "./adjustments.js";
import { MIN_CROP_FRACTION } from "./crop.js";
import { DEGREES_PER_QUARTER, GEOMETRY_SPECS, LAST_QUARTER_TURN } from "./geometry.js";
import { FILTER_NAMES, FULL_INTENSITY } from "./filters.js";
import { MAX_MASKS, MAX_NAME_LENGTH } from "./masks.js";

const CROP_FIELDS = ["x", "y", "width", "height"] as const;
type CropField = (typeof CROP_FIELDS)[number];
const CROP_FIELD_SCHEMA: Record<CropField, { minimum: number; description: string }> = {
  x: { minimum: 0, description: "Left edge, 0..1 of the width." },
  y: { minimum: 0, description: "Top edge, 0..1 of the height." },
  width: { minimum: MIN_CROP_FRACTION, description: `Width kept, ${MIN_CROP_FRACTION}..1 of the width.` },
  height: { minimum: MIN_CROP_FRACTION, description: `Height kept, ${MIN_CROP_FRACTION}..1 of the height.` },
};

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
        // The range is in minimum/maximum and "0 is unchanged" is said once on the parent: this is sent every turn.
        description: spec.unit ? `${spec.label} (${spec.unit})` : spec.label,
      },
    ]),
  );

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: RETOUCH_TOOL_NAME,
  description:
    "Show a photo on the Canvas with tone and colour adjustments, a filter look, rotation, perspective, straightening, flips and a crop applied, for the user to review, fine-tune with sliders and save. " +
    "The original file is never modified. Each call carries the WHOLE set of values (absolute, not changes from the last call); an omitted value is neutral (0, false, or the whole frame for the crop).",
  prompt:
    `When the user asks to retouch, correct or adjust a photo, look at the image yourself first (read the file), decide the values, and call ${RETOUCH_TOOL_NAME} ` +
    "with its absolute path. " +
    "If the photo is on its side or upside down, set geometry.rotate (clockwise). " +
    "If the horizon or a vertical edge is tilted (judged on the photo after the rotation and any perspective correction), set geometry.straighten: positive turns the picture clockwise (rotate and straighten apply before any flip), so a horizon that " +
    "runs DOWN to the right needs a NEGATIVE value, one that runs UP to the right a positive one. Say in `note` the tilt you measured " +
    "(for example 'horizon tilted 2.5 degrees down to the right'). " +
    "To change only part of the photo (darken the sky, lift a face), add masks. If lines that should be parallel converge, set geometry.perspectiveVertical / perspectiveHorizontal (applied after the rotation, before straightening). " +
    "To crop, set geometry.crop in fractions of the photo as it looks after all the other geometry; for a given pixel aspect ratio r on a W x H " +
    "photo, width / height in fractions is r x H / W (a centred square of a 3:2 landscape is x 1/6, y 0, width 2/3, height 1). For a look rather than a correction, set filter and keep the adjustments for what the photo itself needs. When asked to auto-adjust, decide every value yourself from the photo and the measurements given, and say why in note. To revise, call again with the full set of values. When the user sends back values they set by hand, start from those.",
  parameters: {
    type: "object",
    properties: {
      imagePath: { type: "string", description: "Absolute path of the photo (JPEG, PNG, WebP, AVIF, GIF or BMP). `~/` is allowed." },
      adjustments: {
        type: "object",
        properties: sliderProperties(ADJUSTMENT_SPECS),
        description: "The adjustment values; 0 leaves one unchanged, and an omitted one is 0.",
      },
      geometry: {
        type: "object",
        properties: {
          ...sliderProperties(GEOMETRY_SPECS),
          rotate: {
            type: "number",
            minimum: 0,
            maximum: LAST_QUARTER_TURN,
            multipleOf: DEGREES_PER_QUARTER,
            description: "Quarter turns clockwise: 0, 90, 180 or 270 degrees. Applied first.",
          },
          flipHorizontal: { type: "boolean", description: "Mirror left and right, after rotating and straightening." },
          flipVertical: { type: "boolean", description: "Mirror top and bottom, after rotating and straightening." },
          crop: {
            type: "object",
            properties: Object.fromEntries(CROP_FIELDS.map((field) => [field, { type: "number", maximum: 1, ...CROP_FIELD_SCHEMA[field] }])),
            required: [...CROP_FIELDS],
            description: "Applied last: the part to keep, as fractions of the photo after the other geometry. Omit for the whole photo.",
          },
        },
        description:
          "Rotation, perspective, straightening, flips and crop, applied in that order. Straightening enlarges the photo just enough that the frame shows no blank corner (its edges are trimmed). Omitted values are neutral: 0, false, or the whole frame for the crop.",
      },
      filter: {
        type: "object",
        properties: {
          name: { type: "string", enum: [...FILTER_NAMES], description: "The look." },
          intensity: {
            type: "number",
            minimum: 0,
            maximum: FULL_INTENSITY,
            description: `How strongly, 0..${FULL_INTENSITY} percent; omitted is ${FULL_INTENSITY}.`,
          },
        },
        required: ["name"],
        description: "A look laid over the adjustments (its values are added to them, scaled by intensity). Omit for none.",
      },
      masks: {
        type: "array",
        maxItems: MAX_MASKS,
        description: "Parts of the photo with their own adjustments, laid over the global ones, in fractions of the finished frame.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", maxLength: MAX_NAME_LENGTH, description: "What the part is, e.g. 'sky'." },
            shape: {
              type: "object",
              properties: { kind: { type: "string", enum: ["linear", "radial", "brush"] } },
              required: ["kind"],
              description:
                "linear: {kind, x1, y1, x2, y2}, full effect at (x1, y1) fading to none at (x2, y2). " +
                "radial: {kind, cx, cy, rx, ry, angle, feather 0..100, invert}, full inside the ellipse; invert for everything outside it. " +
                "brush: painted by the user on the card; pass it back unchanged.",
            },
            adjustments: { type: "object", description: "Any of the light and colour adjustment keys, with their ranges." },
          },
          required: ["name", "shape", "adjustments"],
        },
      },
      note: { type: "string", description: "One line on what the adjustments are meant to achieve, shown on the card." },
    },
    required: ["imagePath", "adjustments"],
  },
};
