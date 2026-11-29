// Whether a Ctrl-C written now could be the second press that EXITS Claude Code, pure.
//
// Claude Code's prompt treats two Ctrl-C within a short window as "exit": the first empties the box
// (whatever was in it) and arms the window, the second inside it quits. Read from the 2.1.332 bundle
// (`nao=800` and the double-press hook around it); nothing else, typing included, disarms it.
//
// The host types a Ctrl-C of its own to empty the box before a chat or phone send (#572). Inside
// the window that clear is both dangerous and pointless: the Ctrl-C that armed it has just emptied
// the box. So a clear is skipped there, never delayed.

import { PASTE_END, PASTE_START } from "../backends/remoteHost/terminalInput.js";

/** Claude Code's double-press window, measured from the first press. */
export const CLAUDE_EXIT_WINDOW_MS = 800;

/** Added on top: both presses are timed by Claude when it READS them, and a busy process can read
 *  them together, long after the first was written. Skipping a clear costs nothing in the window,
 *  since the box was just emptied, so the margin is generous. */
export const EXIT_WINDOW_MARGIN_MS = 1200;

const CTRL_C = "\x03";

/** The chunk with every bracketed paste removed, each to its end or to the end of the chunk: inside
 *  one a Ctrl-C byte is text, not a key press. Per chunk, with no state between chunks: the browser
 *  sends a paste as one input frame (xterm's `paste()` raises it as one data event, and the app's
 *  own `pasteText` sends it as one message), so a paste is never split across two. */
const outsidePastes = (chunk: string): string => {
  const start = chunk.indexOf(PASTE_START);
  if (start === -1) return chunk;
  const end = chunk.indexOf(PASTE_END, start + PASTE_START.length);
  const after = end === -1 ? "" : outsidePastes(chunk.slice(end + PASTE_END.length));
  return chunk.slice(0, start) + after;
};

/** Whether a chunk written to a terminal carries a Ctrl-C key press. */
export const carriesCtrlC = (chunk: string): boolean => outsidePastes(chunk).includes(CTRL_C);

/** Whether a Ctrl-C now would land inside the exit window armed by the last one, given how long ago
 *  that was. Infinity (no Ctrl-C seen) is outside; a value that is not a number says nothing, and a
 *  clear is only safe when the host can vouch for it, so it reads as inside. */
export const insideCtrlCExitWindow = (msSinceLastCtrlC: number): boolean =>
  Number.isNaN(msSinceLastCtrlC) || msSinceLastCtrlC <= CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS;
