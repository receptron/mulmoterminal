import View from "./View.vue";
import css from "./style.css?inline";
import { compositionIdentity } from "./identity.js";
import { COMPOSE_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: COMPOSE_TOOL_NAME,
  viewComponent: View,
  css,
  identityOf: compositionIdentity,
};
