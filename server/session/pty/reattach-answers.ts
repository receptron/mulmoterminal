// Whether a spawn for a session id would attach a surviving tmux session, answered once,
// asynchronously, before a synchronous spawn, and read by everything inside that spawn. The answer
// lives only for the synchronous call it wraps: it is a probe moved off the event loop, not a cache.

export interface ReattachAnswers {
  /** Run `spawn` with `reattach` as the answer for `sessionId`; gone when `spawn` returns or throws. */
  during: <T>(sessionId: string, reattach: boolean, spawn: () => T) => T;
  /** The answer for `sessionId` inside `during`, else undefined (the caller probes tmux itself). */
  known: (sessionId: string) => boolean | undefined;
}

export function createReattachAnswers(): ReattachAnswers {
  const answers = new Map<string, boolean>();
  return {
    during(sessionId, reattach, spawn) {
      const outer = answers.get(sessionId);
      answers.set(sessionId, reattach);
      try {
        return spawn();
      } finally {
        if (outer === undefined) answers.delete(sessionId);
        else answers.set(sessionId, outer);
      }
    },
    known: (sessionId) => answers.get(sessionId),
  };
}
