import View from "./View.vue";
import css from "./style.css?inline";
import { compositionIdentity } from "./identity.js";
import { COMPOSE_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: COMPOSE_TOOL_NAME,
  viewComponent: View,
  css,
  // Its card is a dark editor drawn in the theme's own colours, so the frame's forced white surface would only box it in.
  followsAppearance: true,
  identityOf: compositionIdentity,
};
