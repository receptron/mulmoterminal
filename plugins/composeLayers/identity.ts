import { payloadString } from "../../src/utils/canvasIdentity.js";

/** One card per titled document: a later call with the same title replaces the earlier card. An untitled one stands alone. */
export const compositionIdentity = (result: unknown): string | null => payloadString(result, "title");
