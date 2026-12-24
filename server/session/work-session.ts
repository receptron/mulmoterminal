// The session that work goes on in, by its conversation (#4308). An agent that names its own conversations has one under
// another id than its session, and the lists know a stopped one by that id only. Opened under it, whoever follows the work
// by its session would not see it run again.
import { messageOf } from "../errors.js";

type SessionOf = (conversation: string) => Promise<string | null>;

let sessionOf: SessionOf | null = null;

export function setWorkSessionOf(lookup: SessionOf): void {
  sessionOf = lookup;
}

/** What is asked for itself when it is nobody's work, or that cannot be told: the conversation opens all the same. */
export async function workSessionOf(asked: string | null): Promise<string | null> {
  try {
    return (asked && (await sessionOf?.(asked))) ?? asked;
  } catch (err) {
    console.error(`[work-session] ${messageOf(err)}`);
    return asked;
  }
}
