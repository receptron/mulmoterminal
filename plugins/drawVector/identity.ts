import { payloadString } from "../../src/utils/canvasIdentity.js";

/** One card per titled drawing: a later call with the same title replaces the earlier card. An untitled one stands alone. */
export const drawingIdentity = (result: unknown): string | null => payloadString(result, "title");
