// The sessions whose terminal here died while tmux was seen to hold them (#4329). Never one that was closed, or whose
// terminal was replaced.
import { heldSessions } from "../agents-at-work.js";
import type { PtyEntry } from "../types.js";

type LostTerminal = Pick<PtyEntry, "agent" | "cwd">;

// Weakly: the entry holds the screen's buffer, and a session may never be opened again.
const lost = new Map<string, LostTerminal & { terminal: WeakRef<PtyEntry> }>();

export function noteTerminalLost(session: string, terminal: PtyEntry): void {
  [...lost.keys()].filter((id) => !heldSessions.has(id)).forEach(forgetTerminalLost);
  lost.set(session, { agent: terminal.agent, cwd: terminal.cwd, terminal: new WeakRef(terminal) });
}

/** The session has a terminal again. */
export const forgetTerminalLost = (session: string): boolean => lost.delete(session);

export const lostTerminalOf = (session: string): LostTerminal | undefined => lost.get(session);

/** This terminal is the last one the session had, and it was lost: a new one takes the note away. */
export const isLostTerminal = (session: string, terminal: PtyEntry): boolean => lost.get(session)?.terminal.deref() === terminal;
