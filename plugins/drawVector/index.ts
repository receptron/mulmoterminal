import View from "./View.vue";
import css from "./style.css?inline";
import { drawingIdentity } from "./identity.js";
import { DRAW_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: DRAW_TOOL_NAME,
  viewComponent: View,
  css,
  // Its card is a dark editor drawn in the theme's own colours, so the frame's forced white surface would only box it in.
  followsAppearance: true,
  identityOf: drawingIdentity,
};
