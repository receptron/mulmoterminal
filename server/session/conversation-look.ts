// Whether the look for the conversation of an agent, started in one terminal, still speaks for its session (#4329). The agent
// goes on in tmux when that terminal is lost. After a close, or in a terminal put in its place, what appears in the
// directory may be another session's.
import { tmuxHoldsAgentNow } from "../infra/process/tmux-agent-held.js";
import { heldSessions } from "./agents-at-work.js";
import { isLostTerminal } from "./pty/lost-terminals.js";
import { ptys } from "./registry.js";
import type { PtyEntry } from "./types.js";

/** For each round of the look: what is known, without asking tmux. */
export const mayLookFor = (session: string, terminal: PtyEntry): boolean =>
  ptys.get(session) === terminal || (isLostTerminal(session, terminal) && heldSessions.has(session));

/** Right before a conversation is written down as the session's, which is for good. Synchronous, so that nothing changes in between. */
export const mayRecordFor = (session: string, terminal: PtyEntry): boolean =>
  ptys.get(session) === terminal || (isLostTerminal(session, terminal) && tmuxHoldsAgentNow(session));
