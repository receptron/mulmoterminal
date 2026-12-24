// The pub/sub channel carrying "this session is to get a cell, and none has it yet". An open grid places it. Not every agent's
// start is on the `sessions` channel, and what comes there is read as the state of a session (see ptyOpenedChannel.ts).
export const SESSION_UNPLACED_CHANNEL = "session-unplaced";

export interface SessionUnplacedEvent {
  sessionId: string;
}
