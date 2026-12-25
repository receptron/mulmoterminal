// Whose a claimed codex rollout is, where that is known. The claims themselves are the registry's.
import { claimedCodexRollouts } from "./registry.js";

/** The rollouts that a session's own codex was seen to have open, by file. */
const owners = new Map<string, string>();

export const noteOwnCodexRollout = (sessionId: string, file: string): void => {
  owners.set(file, sessionId);
};

/** The claimed ones that this session may not take. Its own stays claimed when its terminal goes, for what looks for it next. */
export const codexRolloutsOfOthers = (sessionId: string): ReadonlySet<string> =>
  new Set([...claimedCodexRollouts].filter((file) => owners.get(file) !== sessionId));
