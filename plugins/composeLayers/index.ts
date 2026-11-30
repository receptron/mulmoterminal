import View from "./View.vue";
import css from "./style.css?inline";
import { payloadString } from "../../src/utils/canvasIdentity.js";
import { COMPOSE_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: COMPOSE_TOOL_NAME,
  viewComponent: View,
  css,
  // One card per titled document: a later call with the same title replaces the earlier card. An untitled one stands alone.
  identityOf: (result: unknown): string | null => payloadString(result, "title"),
};
