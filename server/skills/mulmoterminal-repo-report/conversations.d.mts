import type { Window } from "./figures.mjs";
import type { PullRequest } from "./turns.mjs";

export type Conversation = object;
export interface ConversationFigures {
  prsMatched: number;
  openHours: number;
  waitingForPersonHours: number;
  waitingForPersonWallClockHours: number;
  waitingForCiHours: number;
  agentAndUnclassifiedHours: number;
  replies: { count: number; acceptedSuggestions: number; medianWaitMinutes: number | null; repeated: { text: string; count: number }[] };
}
export function newConversation(): Conversation;
export function foldEntry(conversation: Conversation, entry: unknown, repo: string, until?: number): Conversation;
export function readConversations(
  repo: string,
  since: number,
  options?: { root?: string; until?: number; signal?: AbortSignal; onSkipped?: (file: string) => void },
): Promise<Conversation[]>;
export function conversationFigures(prs: readonly PullRequest[], conversations: readonly Conversation[], window: Window): ConversationFigures | null;
