// The sessions whose terminal here died while tmux was seen to hold them (#4329). Never one that was closed, or whose
// terminal was replaced.
import { heldSessions } from "../agents-at-work.js";
import { antigravityConfirmedConversations, antigravityUncheckedSurvivors } from "../registry.js";
import type { PtyEntry } from "../types.js";

type LostTerminal = Pick<PtyEntry, "agent" | "cwd">;

// Weakly: the entry holds the screen's buffer, and a session may never be opened again.
const lost = new Map<string, LostTerminal & { terminal: WeakRef<PtyEntry> }>();

export function noteTerminalLost(session: string, terminal: PtyEntry): void {
  [...lost.keys()].filter((id) => !heldSessions.has(id)).forEach(forgetEnded);
  lost.set(session, { agent: terminal.agent, cwd: terminal.cwd, terminal: new WeakRef(terminal) });
}

// Nothing here reaped it, which is what lets go of a live session's locks otherwise.
function forgetEnded(session: string): void {
  lost.delete(session);
  antigravityConfirmedConversations.delete(session);
  antigravityUncheckedSurvivors.delete(session);
}

/** The session has a terminal again. */
export const forgetTerminalLost = (session: string): boolean => lost.delete(session);

/** While tmux was last seen to hold it. */
export const lostTerminalOf = (session: string): LostTerminal | undefined => (heldSessions.has(session) ? lost.get(session) : undefined);

/** This terminal is the last one the session had, and it was lost: a new one takes the note away. */
export const isLostTerminal = (session: string, terminal: PtyEntry): boolean => lost.get(session)?.terminal.deref() === terminal;
