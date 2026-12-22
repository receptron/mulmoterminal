import type { Asked } from "./arguments.mjs";
import type { ConversationFigures, readConversations } from "./conversations.mjs";
import type { Figures } from "./figures.mjs";
import type { readPullRequests } from "./github.mjs";
import type { Turn } from "./turns.mjs";

export interface Readers {
  readPullRequests: typeof readPullRequests;
  readConversations: typeof readConversations;
  onPage?: (count: number) => void;
}
export interface Report {
  figures: Figures & {
    since: string;
    until: string;
    stoppedAtMax: boolean;
    openPrsNotRead: number;
    namedAsBots: string[];
    conversations: (ConversationFigures & { filesTooLargeToRead: number }) | null;
  };
  detail: {
    number: number;
    incomplete: boolean;
    lastCommit: {
      id: string;
      at: string;
      checks: { name: string; triggered: string | null; start: string | null; end: string | null; result: string | null }[];
    } | null;
    turns: { from: string; to: string; turn: Turn; login: string | null }[];
  }[];
}
export function report(asked: Asked, readers: Readers): Promise<Report>;
