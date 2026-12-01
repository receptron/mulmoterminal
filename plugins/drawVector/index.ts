import View from "./View.vue";
import css from "./style.css?inline";
import { drawingIdentity } from "./identity.js";
import { DRAW_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: DRAW_TOOL_NAME,
  viewComponent: View,
  css,
  identityOf: drawingIdentity,
};
