// What the host hands every editor plugin's view, and what the view sends back.
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";

export interface EditorViewProps {
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}

export type EditorViewEmits = { updateResult: [update: Partial<ToolResult>] };
