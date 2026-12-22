// Whether a terminal slot is opening its session, or goes on with one, and which of the server's closes that is newer
// than (#4216).

export interface SlotOpening {
  /** Names the user's opening of the session, until the server has started it. */
  opening: string | null;
  /** The number of the last close the server had made when it started or reattached the session. */
  closesSeen: number | null;
}

export const openingFor = (opened: boolean): SlotOpening => ({ opening: opened ? crypto.randomUUID() : null, closesSeen: null });

/** What a slot pointed at another session starts from: nothing the server said of the one it held. */
export const pointedAt = (knownSessionId: string | null, opened: boolean) => ({
  ...openingFor(opened),
  knownSessionId,
  knownCwd: null,
  knownCredential: null,
  reconnectAttempts: 0,
  sawExit: false,
});

/** After the server's `session` frame. */
export const answeredBy = (frame: Record<string, unknown>): SlotOpening => ({
  opening: null,
  closesSeen: typeof frame.closes === "number" ? frame.closes : null,
});

/** Whether the notice of that close is about a terminal before this one. */
export const isAfterClose = ({ opening, closesSeen }: SlotOpening, close: number | undefined): boolean =>
  opening !== null || (close !== undefined && closesSeen !== null && close <= closesSeen);
