// What GET /api/session/:id answers, given what this process remembers and what the
// transcript says.
//
// The rule is a precedence with a sentinel, and the two halves of it live in different files:
// `/clear` writes an EMPTY STRING into the live maps (hook-routes.ts), and this is the reader
// that must let that empty string win over the transcript. `??` does; `||` does not.
//
// That is the whole reason this is a tested function. Someone tidying `?? transcriptPrompt`
// into `|| transcriptPrompt` — or changing the writer's `set(id, "")` into `delete(id)` —
// brings the pre-clear prompt and the pre-clear reply back into the cockpit. It reads as
// plausible output, so it survives review, and the user sees a session that appears to still
// be working on the task they just abandoned.
//
// A restart is the sentinel's blind spot, and `transcriptCleared` is what covers it: the maps
// holding the "" are gone while the transcript is still frozen exactly as it was, so without the
// mark the fallback hands back the ended conversation on the first fetch after a restart (#1085).

export interface LiveSessionState {
  // Present, including as "", once this process has seen the session. Absent means "this
  // process knows nothing" — only then does the transcript speak.
  lastPrompt?: string | undefined;
  lastResponse?: string | undefined;
  aiTitle?: string | undefined;
  // The user's own note. Absent means there is none — an erased memo is DELETED from the store
  // rather than kept as "", so there is no cleared-vs-unknown distinction to preserve here.
  memo?: string | undefined;
}

export interface TranscriptSessionState {
  lastPrompt: string | null;
  lastResponse: string | null;
  /** What `/rename` last set, read from the transcript. */
  customTitle: string | null;
}

export interface SessionActivity {
  working?: boolean;
  waiting?: boolean;
  event?: string | null;
  background?: number;
}

export interface SessionDetailView {
  working: boolean;
  waiting: boolean;
  event: string | null;
  // Background tasks the last turn left running (#3977). Sent here too: the cell reads an absent
  // count as none, so a detail fetch without it would end the state the push just set.
  background: number;
  lastPrompt: string | null;
  lastResponse: string | null;
  aiTitle: string | null;
  customTitle: string | null;
  memo: string | null;
}

// `transcriptCleared`: whether the session moved off its transcript with no successor to read
// (transcriptIdOf answered null), so `transcript` describes nothing the cell shows. Separate from the "" sentinel because the
// two survive different things — the sentinel lives in a map this process loses on restart, while
// the mark is persisted.
export function sessionDetailView(
  live: LiveSessionState,
  transcript: TranscriptSessionState,
  activity: SessionActivity,
  transcriptCleared: boolean,
): SessionDetailView {
  // What the clear wrote, restated for a process that no longer holds it. "" and not null: an
  // empty string is a value, so it survives the roster's merge and blanks the row, where null
  // reads as "no news" and leaves the pre-clear text on screen (rosterPhase.ts).
  const fallback = transcriptCleared ? { lastPrompt: "", lastResponse: "" } : transcript;
  return {
    // An absent activity record is an idle session, not an unknown one — the cockpit renders
    // a dot either way and "unknown" has no dot to render.
    working: activity.working ?? false,
    waiting: activity.waiting ?? false,
    event: activity.event ?? null,
    background: activity.background ?? 0,
    lastPrompt: live.lastPrompt ?? fallback.lastPrompt,
    lastResponse: live.lastResponse ?? fallback.lastResponse,
    // This process's title only, never a fresh read of the on-disk one. Since #1769 the value
    // ORIGINATES on disk (the title manager copies Claude's own ai-title in), but going through
    // the manager is what keeps the /clear contract: a cleared session has no live title, and
    // reading disk here would put the pre-clear one back on screen (#1085).
    aiTitle: live.aiTitle ?? null,
    // The transcript's, so a cleared session shows none: the name was given to the conversation the
    // user ended, and the same persisted mark that blanks the prompt covers it across a restart.
    customTitle: transcriptCleared ? null : transcript.customTitle,
    memo: live.memo ?? null,
  };
}
