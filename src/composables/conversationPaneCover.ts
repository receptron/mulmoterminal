import { createGlobalFlag } from "./globalFlag";
import type { RightPane } from "../components/gridCell";

// Whether the conversation pane opens over the enlarged terminal instead of beside it (#4244),
// hydrated from /api/config and read by the grid as a pane arrives. Off unless the config says
// `true`: the conversation is mostly opened to read against the terminal, or to type from.
const flag = createGlobalFlag("conversationPaneCoversTerminal", false);

export const conversationPaneCoversTerminal = flag.state;
export const setConversationPaneCoversTerminal = flag.set;
export const saveConversationPaneCoversTerminal = flag.save;

/** Whether a pane coming on screen takes the terminal's place without being expanded by hand. */
export const arrivesOverTerminal = (pane: RightPane | null): boolean => pane === "transcript" && flag.read();
