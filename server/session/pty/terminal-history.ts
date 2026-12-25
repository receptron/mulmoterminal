/** A captured pane as text to read and copy: without the blanks that pad a line, or the empty rows under the last one. */
export const historyTextOf = (captured: string): string =>
  captured
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trimEnd();

export interface HistorySources {
  /** Whether the session runs in tmux, or undefined for one this process has no terminal for. */
  inTmux: (sessionId: string) => boolean | undefined;
  captureTmux: (sessionId: string) => Promise<string | null>;
}

/** Everything a session's terminal still holds, or null when it runs without tmux, whose scrollback only the browser has.
 *  Throws when tmux holds it and did not answer, so a part of the output is never passed off as all of it. */
export async function terminalHistoryOf(sessionId: string, sources: HistorySources): Promise<string | null> {
  if (sources.inTmux(sessionId) === false) return null;
  const captured = await sources.captureTmux(sessionId);
  if (captured === null) throw new Error("tmux did not return this session's output");
  return historyTextOf(captured);
}
