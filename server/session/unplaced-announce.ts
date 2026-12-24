import { messageOf } from "../errors.js";
import { SESSION_UNPLACED_CHANNEL, type SessionUnplacedEvent } from "../../common/sessionUnplacedChannel.js";

type Publish = (channel: string, data: SessionUnplacedEvent) => void;

let publish: Publish | null = null;

/** Set by the server once pub/sub exists; a session marked before then is found by the grid when it connects. */
export function publishUnplacedOn(next: Publish | null): void {
  publish = next;
}

/** Only once it is among the unplaced ones: the grid asks for those when it hears this. */
export function announceUnplaced(sessionId: string): void {
  try {
    publish?.(SESSION_UNPLACED_CHANNEL, { sessionId });
  } catch (err) {
    console.warn(`[unplaced-sessions] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}
