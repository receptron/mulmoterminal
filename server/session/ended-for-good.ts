// Tells who keeps a record of a session's work that somebody ended the session for good (#4365): with its cell's button, from
// a list of sessions, or by asking for the close. A restart of the session is not told, and neither is an agent that ended itself.
import { messageOf } from "../errors.js";

type Listener = (sessionId: string) => void;

const listeners = new Set<Listener>();

export function onEndedForGood(listener: Listener): void {
  listeners.add(listener);
}

export function noteEndedForGood(sessionId: string): void {
  listeners.forEach((listener) => {
    try {
      listener(sessionId);
    } catch (err) {
      console.error(`[session] could not note that ${sessionId} was ended: ${messageOf(err)}`);
    }
  });
}
