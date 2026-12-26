// What codex calls one of our sessions: the `/rename` name, or the one codex gives a thread itself.
// Nothing in codex's index tells the two apart, so either is the session's name (#4367).
import { codexRollouts, codexRolloutsHydrated } from "../../session/registry.js";
import { codexHomeOf, readThreadName } from "./codex-thread-names.js";

/** null when the session has no name, undefined when the index could not be read. */
export async function codexSessionName(sessionId: string, sessionsRoot: string): Promise<string | null | undefined> {
  await codexRolloutsHydrated;
  return readThreadName(codexHomeOf(sessionsRoot), codexRollouts.get(sessionId)?.conversationId ?? sessionId);
}
