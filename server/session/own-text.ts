// Text of the host's own that is, or is about to be, in a session's input box: a line typed now would go out together with it.
import { textLeftInBox } from "./left-in-box.js";
import { ptys } from "./registry.js";

/** An implementer's first prompt is typed once its agent is ready, by a way of its own that waits for no other sender. */
function isFirstPromptDue(sessionId: string, now: number): boolean {
  const { isPromptTyped, typePromptUntilMs } = ptys.get(sessionId) ?? {};
  return typePromptUntilMs !== undefined && isPromptTyped !== true && now < typePromptUntilMs;
}

export const holdsOwnText = (sessionId: string, now = Date.now()): boolean => textLeftInBox(sessionId, now) || isFirstPromptDue(sessionId, now);
