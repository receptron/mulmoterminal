// Whether the look for the conversation of an agent, started in one terminal, still speaks for its session (#4329). The agent
// goes on in tmux when that terminal is lost. After a close, or in a terminal put in its place, what appears in the
// directory may be another session's.
import { tmuxHoldsAgentNow } from "../infra/process/tmux-agent-held.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { agentsHere, heldSessions } from "./agents-at-work.js";
import { isLostTerminal } from "./pty/lost-terminals.js";
import { ptys } from "./registry.js";
import type { PtyEntry } from "./types.js";

const LOOK_AGAIN_MS = 10_000;

/** For each round of the look: what is known, without asking tmux. */
export const mayLookFor = (session: string, terminal: PtyEntry): boolean =>
  ptys.get(session) === terminal || (isLostTerminal(session, terminal) && heldSessions.has(session));

/** Right before a conversation is written down as the session's, which is for good. Synchronous, so that nothing changes in between. */
export const mayRecordFor = (session: string, terminal: PtyEntry): boolean =>
  ptys.get(session) === terminal || (isLostTerminal(session, terminal) && tmuxHoldsAgentNow(session));

/** For a look that knows a conversation only by when it appeared. Without its terminal it leaves the field to any other session of
 *  the agent that works where the look sees: it would take that one's conversation, and keep it from recording its own. */
export const mayGuessFor = (session: string, terminal: PtyEntry, sees: "its directory" | "every directory"): boolean =>
  ptys.get(session) === terminal ||
  !agentsHere().some(
    ([id, { agent, cwd }]) => id !== session && agent === terminal.agent && (sees === "every directory" || canonicalPath(cwd) === canonicalPath(terminal.cwd)),
  );

/** After a find that might not be recorded. tmux may only have been too slow to answer, and the agent goes on: a look that ended
 *  there would leave it without its conversation. Not at once, as each find asks tmux while everything else waits. */
export function lookAgainLater(goesOn: () => boolean, look: () => void): void {
  if (goesOn()) setTimeout(() => goesOn() && look(), LOOK_AGAIN_MS).unref();
}
