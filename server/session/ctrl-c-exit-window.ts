// Whether a Ctrl-C written now could be the second press that EXITS Claude Code, pure.
//
// Claude Code's prompt treats two Ctrl-C within a short window as "exit": the first empties the box
// (whatever was in it) and arms the window, the second inside it quits. Read from the 2.1.332 bundle
// (`nao=800` and the double-press hook around it); nothing else, typing included, disarms it.
//
// The host types a Ctrl-C of its own to empty the box before a chat or phone send (#572). Inside
// the window that clear is both dangerous and pointless: the Ctrl-C that armed it has just emptied
// the box. So a clear is skipped there, never delayed.

/** Claude Code's double-press window, measured from the first press. */
export const CLAUDE_EXIT_WINDOW_MS = 800;

/** Added on top: both presses are timed by Claude when it READS them, and a busy process can read
 *  them together, long after the first was written. Skipping a clear costs nothing in the window,
 *  since the box was just emptied, so the margin is generous. */
export const EXIT_WINDOW_MARGIN_MS = 1200;

const CTRL_C = "\x03";

/** Whether a chunk written to a terminal carries a Ctrl-C. */
export const carriesCtrlC = (chunk: string): boolean => chunk.includes(CTRL_C);

/** Whether a Ctrl-C now would land inside the exit window armed by the last one, given how long ago
 *  that was. Infinity (no Ctrl-C seen) is outside; a value that is not a number says nothing, and a
 *  clear is only safe when the host can vouch for it, so it reads as inside. */
export const insideCtrlCExitWindow = (msSinceLastCtrlC: number): boolean =>
  Number.isNaN(msSinceLastCtrlC) || msSinceLastCtrlC <= CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS;
