// Every pty is registered through here, so "a terminal now exists for this session" is announced in
// one place rather than at each spawner.
import { forgetSessionClosed } from "../closed-sessions.js";
import { forgetJustEnded } from "../just-ended.js";
import { ptys } from "../registry.js";
import { forgetTerminalLost } from "./lost-terminals.js";
import type { PtyEntry } from "../types.js";
import { isStartedHere } from "./started-here.js";
import { messageOf } from "../../errors.js";

type PtyRegisteredListener = (sessionId: string, entry: PtyEntry) => void;

let listener: PtyRegisteredListener | null = null;
let anewListener: ((sessionId: string) => void) | null = null;

/** Set by the server once pub/sub exists; a registration before then announces nothing. */
export function onPtyRegistered(next: PtyRegisteredListener | null): void {
  listener = next;
}

/** Told of a session whose program was started now, rather than attached to: whoever was at work in it before is gone. */
export function onSessionOpenedAnew(next: ((sessionId: string) => void) | null): void {
  anewListener = next;
}

/** The announcement is extra: a listener that throws is logged, and the spawn that called this
 *  carries on with its pty registered. */
function announce(sessionId: string, tell: () => void): void {
  try {
    tell();
  } catch (err) {
    console.warn(`[pty] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}

export function registerPty(sessionId: string, entry: PtyEntry): void {
  ptys.set(sessionId, entry);
  forgetSessionClosed(sessionId);
  forgetJustEnded(sessionId);
  forgetTerminalLost(sessionId);
  if (isStartedHere(entry)) announce(sessionId, () => anewListener?.(sessionId));
  announce(sessionId, () => listener?.(sessionId, entry));
}
