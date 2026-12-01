import { payloadString } from "../../src/utils/canvasIdentity.js";

/** One card per video path as spelled: a later call for the same video replaces the earlier card. */
export const videoEditIdentity = (result: unknown): string | null => payloadString(result, "videoPath");
