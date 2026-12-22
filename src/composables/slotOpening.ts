// Whether a terminal slot is opening its session, or goes on with one, and what the server's closes mean for it (#4216).
import { isCloseMark, isLaterClose, type CloseMark } from "../../common/closeMark";

export interface SlotOpening {
  /** Names the user's opening of the session, until the server has started or refused it. */
  opening: string | null;
  /** The last close the server had made when it started or reattached the session. */
  closesSeen: CloseMark | null;
  /** A close heard of while the opening was not answered: only the answer says which of the two came last. */
  closeInDoubt: CloseMark | null;
  /** The session a view asked this slot for, when the server answered with another and no view was there to hear it. */
  unheardFor: string | null;
}

export const openingFor = (opened: boolean): SlotOpening => ({
  opening: opened ? crypto.randomUUID() : null,
  closesSeen: null,
  closeInDoubt: null,
  unheardFor: null,
});

/** What a slot pointed at another session starts from: nothing the server said of the one it held. */
export const pointedAt = (knownSessionId: string | null, opened: boolean) => ({
  ...openingFor(opened),
  knownSessionId,
  knownCwd: null,
  knownCredential: null,
  reconnectAttempts: 0,
  sawExit: false,
});

type Slot = SlotOpening & { knownSessionId: string | null };

/** The slot after the server's `session` frame. `isHeard`: a view is there to be told the id. */
export function answeredBy(slot: Slot, frame: { id: string; closes?: unknown }, isHeard: boolean): Slot {
  const asked = slot.unheardFor ?? slot.knownSessionId;
  return {
    opening: null,
    closesSeen: isCloseMark(frame.closes) ? frame.closes : null,
    closeInDoubt: null,
    unheardFor: isHeard || asked === frame.id ? null : asked,
    knownSessionId: frame.id,
  };
}

/** Whether the slot's session was closed after the server sent this `session` frame, by a notice that came before it. A
 *  frame naming another session has nothing to do with the close of the one asked for. */
export const closedBeforeAnswer = ({ closeInDoubt, knownSessionId }: Slot, frame: { id?: unknown; closes?: unknown }): boolean =>
  closeInDoubt !== null && frame.id === knownSessionId && isCloseMark(frame.closes) && isLaterClose(closeInDoubt, frame.closes);

/** Whether the notice of that close is not for the terminal this slot has: it runs another session than its cell knows,
 *  or was opened since. While its opening is not answered the slot keeps the notice, for the answer to settle. A close of
 *  a server other than the one that answered is for it: the slot has not connected since. */
export function outlives(slot: SlotOpening | undefined, close: CloseMark | undefined): boolean {
  if (!slot) return false;
  if (slot.opening !== null) slot.closeInDoubt = close ?? slot.closeInDoubt;
  if (slot.unheardFor !== null || slot.opening !== null) return true;
  const { closesSeen } = slot;
  return close !== undefined && closesSeen !== null && close.server === closesSeen.server && !isLaterClose(close, closesSeen);
}

/** The session the slot holds for this view: the one asked for, when what runs is the answer to that and no view heard it. */
export const heldFor = ({ unheardFor, knownSessionId }: Slot, asked: { sessionId: string | null; opened?: boolean }): string | null =>
  unheardFor !== null && unheardFor === asked.sessionId && !asked.opened ? unheardFor : knownSessionId;
