// The dialogs on a session's record that the screen does not show to be gone (dismissedDialog.ts is the rule).
import { openDialogsOf } from "../activity/dialog-record.js";
import type { OpenDialog } from "../activity/open-dialogs.js";
import { lastWriteMs } from "../write-to-session.js";
import { dismissedOn, screenDecides, type DialogClock } from "./dismissedDialog.js";

type ScreenRead = (session: string) => Promise<string | null>;

const HOST_STARTED_MS = Date.now() - process.uptime() * 1000;
const clockOf = (session: string): DialogClock => ({ hostStartedMs: HOST_STARTED_MS, lastWriteMs: lastWriteMs(session) });

// What the screen last said, for the read that cannot see it.
const lastSeenGone = new WeakSet<OpenDialog>();

function isGone(screen: string | null, dialog: OpenDialog): boolean {
  const dismissed = dismissedOn(screen);
  if (dismissed === true) lastSeenGone.add(dialog);
  if (dismissed === false) lastSeenGone.delete(dialog);
  return lastSeenGone.has(dialog);
}

/** Which of a session's open dialogs the screen last showed to be gone: any read of it can change that, with no key and no hook. */
export const seenGone = (session: string): boolean[] => openDialogsOf(session).map((dialog) => lastSeenGone.has(dialog));

/** The open dialogs the screen shows are gone. */
export async function dismissedDialogs(session: string, screenOf: ScreenRead): Promise<ReadonlySet<OpenDialog>> {
  const inQuestion = openDialogsOf(session).filter((dialog) => screenDecides(dialog, clockOf(session)));
  if (inQuestion.length === 0) return new Set();
  const screen = await screenOf(session).catch(() => null);
  return new Set(inQuestion.filter((dialog) => isGone(screen, dialog)));
}

/** The dialogs the session is stopped on now. */
export async function standingDialogs(session: string, screenOf: ScreenRead): Promise<OpenDialog[]> {
  const dismissed = await dismissedDialogs(session, screenOf);
  return openDialogsOf(session).filter((dialog) => !dismissed.has(dialog));
}
