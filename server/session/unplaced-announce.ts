import { messageOf } from "../errors.js";
import type { TerminalAgent } from "../../common/sessionAgent.js";
import { markUnplacedSession } from "./registry.js";
import { SESSION_UNPLACED_CHANNEL, type SessionUnplacedEvent } from "../../common/sessionUnplacedChannel.js";

type Publish = (channel: string, data: SessionUnplacedEvent) => void;

let publish: Publish | null = null;

/** Set by the server once pub/sub exists; a grid finds a session from before then when it connects. */
export function publishUnplacedOn(next: Publish | null): void {
  publish = next;
}

/** For one that is marked, and may be shown now. */
export function announceUnplaced(sessionId: string): void {
  try {
    publish?.(SESSION_UNPLACED_CHANNEL, { sessionId });
  } catch (err) {
    console.warn(`[unplaced-sessions] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}

/** For a session the server starts by itself: an open grid gives it a cell at once, but neither moves to it nor hands it the
 *  keyboard, since the user is at something else. The grid asks for the unplaced ones when it hears of it, so the mark is first. */
export function showQuietly(sessionId: string, agent: TerminalAgent, cwd: string | undefined): void {
  markUnplacedSession(sessionId, agent, false, cwd);
  announceUnplaced(sessionId);
}
