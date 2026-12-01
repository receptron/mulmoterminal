import View from "./View.vue";
import css from "./style.css?inline";
import { videoEditIdentity } from "./identity.js";
import { EDIT_VIDEO_TOOL_NAME } from "./toolDefinition.js";

export const REGISTRATION = {
  toolName: EDIT_VIDEO_TOOL_NAME,
  viewComponent: View,
  css,
  identityOf: videoEditIdentity,
};
