// The phone asked to close a session (#4360). The dependencies are injected, so every answer is tested without a pty or tmux.

export interface CloseTerminalSessionDeps {
  /** Ends the session and closes its cell, as the grid's own close does; false when it is seen to be still there. */
  endAndCloseCell: (sessionId: string) => boolean;
  /** Whether it is certain that nothing of the session is left. */
  isGone: (sessionId: string) => Promise<boolean>;
  now: () => number;
}

export interface CloseRequest {
  sessionId: string;
  /** It may be carried out before this, in milliseconds, and no more at it. */
  expiresAt: number;
}

export type CloseTerminalSessionResult = { ok: true } | { ok: false; error: string };

export const CLOSE_UNCONFIRMED_ERROR = "This session could not be confirmed closed. Reload the list, then try again or close it on the computer.";
export const CLOSE_TOO_LATE_ERROR = "The request to close this session arrived too late, so it was left open. Try again.";

export async function closeTerminalSession(
  { endAndCloseCell, isGone, now }: CloseTerminalSessionDeps,
  { sessionId, expiresAt }: CloseRequest,
): Promise<CloseTerminalSessionResult> {
  // Closed elsewhere, or by an earlier tap whose answer was lost. An id that names nothing must not be recorded as closed.
  if (await isGone(sessionId)) return { ok: true };
  // The channel asks this too, but only as the command arrives: a computer asleep since then would end what was started later.
  if (now() >= expiresAt) return { ok: false, error: CLOSE_TOO_LATE_ERROR };
  const isClosed = endAndCloseCell(sessionId) && (await isGone(sessionId));
  return isClosed ? { ok: true } : { ok: false, error: CLOSE_UNCONFIRMED_ERROR };
}
