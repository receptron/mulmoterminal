// Whether a session is stopped on a dialog its agent reported, as everything that types a line of the host's own asks it.
// The newest hook alone does not say: a background agent's moves it on while the dialog stays open, and none reports an Escape.
// So the record and the screen say it, and the newest hook only where it left nothing on record.
import { mayHoldDialog } from "../activity/activity-hook.js";
<<<<<<< HEAD
import { dialogMark } from "../activity/dialog-record.js";
import { textLeftInBox } from "../left-in-box.js";
=======
import { dialogMark, openDialogsOf } from "../activity/dialog-record.js";
>>>>>>> 5a1e4388c57e1f9cccc0bd1eb4fb43146f4e901f
import { lastHookEvent } from "../registry.js";
import { standingDialogs } from "./standingDialogs.js";

export const waitsOnDialog = async (session: string, screenOf: (session: string) => Promise<string | null>): Promise<boolean> =>
  openDialogsOf(session).length > 0 ? (await standingDialogs(session, screenOf)).length > 0 : mayHoldDialog(lastHookEvent.get(session));

/** What keeps a line of the host's own from a session: one that waits for the user, what changes when that may be over, and
 *  text left in its input box. */
export const holdOnHost = (screenOf: (session: string) => Promise<string | null>) => ({
  permissionPending: (session: string) => waitsOnDialog(session, screenOf),
  holdMark: dialogMark,
  textLeft: textLeftInBox,
});
