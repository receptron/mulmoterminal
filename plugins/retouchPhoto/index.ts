import View from "./View.vue";
import css from "./style.css?inline";
import { payloadString } from "../../src/utils/canvasIdentity.js";
import { RETOUCH_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: RETOUCH_TOOL_NAME,
  viewComponent: View,
  css,
  // One card per image path as spelled: a later call with the same path replaces the earlier card.
  identityOf: (result: unknown): string | null => payloadString(result, "imagePath"),
};
