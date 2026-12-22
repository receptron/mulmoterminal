import type { Asked } from "./arguments.mjs";
import type { readReplacedLines } from "./blame.mjs";
import type { ConversationFigures, readConversations } from "./conversations.mjs";
import type { Coupling } from "./coupling.mjs";
import type { Figures } from "./figures.mjs";
import type { readPullRequests } from "./github.mjs";
import type { RepairFigures } from "./repairs.mjs";
import type { Turn } from "./turns.mjs";

export interface Readers {
  readPullRequests: typeof readPullRequests;
  readConversations: typeof readConversations;
  readReplacedLines: typeof readReplacedLines;
  onPage?: (count: number) => void;
}
export interface Report {
  figures: Figures & {
    repo: string;
    since: string;
    until: string;
    askedSince: string;
    stoppedAtMax: boolean;
    openPrsNotRead: number;
    repairs: RepairFigures;
    coupling: Coupling;
    namedAsBots: string[];
    conversations: (ConversationFigures & { filesTooLargeToRead: number }) | null;
  };
  detail: {
    number: number;
    title: string;
    author: string | null;
    createdAt: string;
    mergedAt: string | null;
    size: number;
    files: string[];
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
