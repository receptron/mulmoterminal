// Whose a claimed codex rollout is, where that is known. The claims themselves are the registry's.
import { claimedCodexRollouts } from "./registry.js";

/** The rollouts that a session's own codex was seen to have open, by file. */
const owners = new Map<string, string>();

export const noteOwnCodexRollout = (sessionId: string, file: string): void => {
  owners.set(file, sessionId);
};

const isOwn = (sessionId: string, file: string): boolean => owners.get(file) === sessionId;

/** The claimed ones that this session may not take. */
export const codexRolloutsOfOthers = (sessionId: string): ReadonlySet<string> => new Set([...claimedCodexRollouts].filter((file) => !isOwn(sessionId, file)));

/** The claims as a session's watch sees and makes them. Its own is never given back: its codex can go on without the terminal,
 *  and what looks for it next, for the same session, still finds it free. */
export const codexClaimsOf = (sessionId: string) => ({
  has: (file: string): boolean => claimedCodexRollouts.has(file) && !isOwn(sessionId, file),
  add: (file: string): unknown => claimedCodexRollouts.add(file),
  delete: (file: string): boolean => !isOwn(sessionId, file) && claimedCodexRollouts.delete(file),
});
