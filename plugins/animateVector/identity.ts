import { payloadString } from "../../src/utils/canvasIdentity.js";

/** One card per titled animation: a later call with the same title replaces the earlier card. An untitled one stands alone. */
export const animationIdentity = (result: unknown): string | null => payloadString(result, "title");
