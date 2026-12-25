// Whether a session is stopped on a dialog its agent reported, as everything that types a line of the host's own asks it.
// The newest hook alone does not say: a background agent's moves it on while the dialog stays open, and none reports an Escape.
// So the record and the screen say it, and the newest hook only where it left nothing on record.
import { mayHoldDialog } from "../activity/activity-hook.js";
import { dialogMark, openDialogsOf } from "../activity/dialog-record.js";
import { holdsOwnText } from "../own-text.js";
import { lastHookEvent } from "../registry.js";
import { seenGone, standingDialogs } from "./standingDialogs.js";

export const waitsOnDialog = async (session: string, screenOf: (session: string) => Promise<string | null>): Promise<boolean> =>
  openDialogsOf(session).length > 0 ? (await standingDialogs(session, screenOf)).length > 0 : mayHoldDialog(lastHookEvent.get(session));

/** What keeps a line of the host's own from a session: one that waits for the user, what changes when that may be over, and
 *  text of the host's own in its input box. */
export const holdOnHost = (screenOf: (session: string) => Promise<string | null>) => ({
  permissionPending: (session: string) => waitsOnDialog(session, screenOf),
  holdMark: (session: string) => JSON.stringify([dialogMark(session), seenGone(session)]),
  textLeft: holdsOwnText,
});
