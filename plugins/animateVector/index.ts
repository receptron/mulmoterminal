import View from "./View.vue";
import css from "./style.css?inline";
import { animationIdentity } from "./identity.js";
import { ANIMATE_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: ANIMATE_TOOL_NAME,
  viewComponent: View,
  css,
  identityOf: animationIdentity,
};
