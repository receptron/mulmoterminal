import { sameRunCommand, type RunCommand } from "../components/runCommand";

/** What a live slot is running, and what the view mounting on it asks for. */
export interface SlotAsk {
  held: { sessionId: string | null; command: RunCommand | null };
  asked: { sessionId: string | null; command: RunCommand | null };
}

/**
 * Whether a view must reconnect a live slot rather than reuse it.
 *
 * A view naming a session the slot is NOT running: the reuse would show it another session's
 * terminal, and the onSession replay would write that wrong pairing back into the persisted grid
 * (#1533). A slot that has not learned an id yet counts as a mismatch too (review on #1534): it was
 * made for a fresh launch whose `session` frame would land on whatever view holds it now. A view
 * with no session in mind keeps the reuse — for a remount of the same cell that replay is the
 * repair. A slot running another command, or none, is a mismatch for a command view (#4108):
 * reusing it would show that process under this command's name.
 */
export function slotMismatch({ held, asked }: SlotAsk): boolean {
  if (!sameRunCommand(held.command, asked.command)) return true;
  return asked.sessionId !== null && held.sessionId !== asked.sessionId;
}
