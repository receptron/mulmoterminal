import View from "./View.vue";
import css from "./style.css?inline";
import { payloadString } from "../../src/utils/canvasIdentity";
import { RETOUCH_TOOL_NAME } from "./toolDefinition";

export const REGISTRATION = {
  toolName: RETOUCH_TOOL_NAME,
  viewComponent: View,
  css,
  // One card per photo: a later call on the same file replaces the earlier one.
  identityOf: (result: unknown): string | null => payloadString(result, "imagePath"),
};
