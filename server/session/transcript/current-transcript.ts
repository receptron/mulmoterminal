// Pure decision for which transcript holds a session's CURRENT conversation.
//
// A `/clear` or an in-session `/resume` moves claude off `${id}.jsonl` while hooks keep arriving
// under our id, and the cleared mark records where it went (cleared-transcripts.ts). Every reader
// that shows "this cell's conversation" asks here, so none of them can show the frozen file, and
// none of them can disagree with the restart about which conversation the cell is in.
//
// A ← fork is followed only once the forked transcript holds the conversation: until its first turn
// it is metadata only, and the conversation is still where the cell was reading before (#3860).

export interface MarkFacts {
  cleared: boolean;
  /** The id the mark recorded claude moving to, if any. */
  successor: string | undefined;
  /** For a fork, the transcript the cell was reading when it arrived. */
  forkedFrom?: string | undefined;
  /** Whether the successor's transcript holds a conversation yet. Asked only for a fork. */
  successorHasConversation?: (() => boolean) | undefined;
}

/** Whether the mark is a fork whose transcript is still empty, so the conversation is `forkedFrom`. */
export function forkIsPending({ cleared, successor, forkedFrom, successorHasConversation }: MarkFacts): boolean {
  return cleared && !!successor && !!forkedFrom && !!successorHasConversation && !successorHasConversation();
}

/** The transcript id to read, or null when the session has moved and there is nothing to read. */
export function currentTranscriptId(id: string, facts: MarkFacts): string | null {
  if (!facts.cleared) return id;
  if (forkIsPending(facts)) return facts.forkedFrom ?? null;
  return facts.successor || null;
}

/** The id the prompts pane reads claude's history under: the one hooks last reported, else the
 *  mark's. Hooks report the forked id from the fork's SessionStart on, so while that fork is empty
 *  the pane reads the conversation before it, as every other reader does. */
export function promptHistoryId(liveId: string | undefined, facts: MarkFacts): string | undefined {
  const reported = liveId ?? facts.successor;
  if (reported && reported === facts.successor && forkIsPending(facts)) return facts.forkedFrom;
  return reported;
}
