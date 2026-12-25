// Sessions the server is about to start again by itself (#4308). A page that only shows one again waits for that: were it
// to resume the session first, the agent would be the user's, and nobody would tell it to go on.
import { messageOf } from "../errors.js";

type Rule = (sessionId: string) => Promise<boolean>;

let rule: Rule | null = null;

/** Whoever starts them again says so. The last one given stands. */
export function setComingBack(next: Rule): void {
  rule = next;
}

/** False when that cannot be told: a cell must open all the same. */
export async function isComingBack(sessionId: string): Promise<boolean> {
  try {
    return rule !== null && (await rule(sessionId));
  } catch (err) {
    console.warn(`[ws] cannot tell whether ${sessionId} is about to go on by itself: ${messageOf(err)}`);
    return false;
  }
}
