// Whether a terminal slot is opening its session, or goes on with one it had (#4216).
export interface SlotOpening {
  /** Names the user's opening of the session, until the server's `session` frame. */
  opening: string | null;
}

export const openingFor = (opened: boolean): SlotOpening => ({ opening: opened ? crypto.randomUUID() : null });

/** What a slot pointed at another session starts from: nothing the server said of the one it held. */
export const pointedAt = (knownSessionId: string | null, opened: boolean) => ({
  ...openingFor(opened),
  knownSessionId,
  knownCwd: null,
  knownCredential: null,
  reconnectAttempts: 0,
  sawExit: false,
});
