// What codex calls one of our sessions: the `/rename` name, or the one codex gives a thread itself.
// Nothing in codex's index tells the two apart, so either is the session's name (#4367).
import { codexRollouts, codexRolloutsHydrated, ptys } from "../../session/registry.js";
import { codexSessionRoot, codexSessionsUnder, sessionHome } from "../../session/session-home.js";
import { codexHomeOf, readThreadName } from "./codex-thread-names.js";

// A running session was bound to its login when it started. Asking codexSessionRoot would, with a
// second login configured, walk every home's rollouts for a key that names none, on every poll.
const sessionsRootOf = (sessionId: string): string => (ptys.has(sessionId) ? codexSessionsUnder(sessionHome("codex", sessionId)) : codexSessionRoot(sessionId));

/** null when the session has no name, undefined when the index could not be read. */
export async function codexSessionName(sessionId: string): Promise<string | null | undefined> {
  await codexRolloutsHydrated;
  return readThreadName(codexHomeOf(sessionsRootOf(sessionId)), codexRollouts.get(sessionId)?.conversationId ?? sessionId);
}
