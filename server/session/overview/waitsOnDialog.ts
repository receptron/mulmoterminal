// Whether a session is stopped on a dialog its agent reported, as everything that types a line of the host's own asks it.
// The newest hook alone does not say: a background agent's moves it on while the dialog stays open.
import { mayHoldDialog } from "../activity/activity-hook.js";
import { dialogMark } from "../activity/dialog-record.js";
import { textLeftInBox } from "../left-in-box.js";
import { lastHookEvent } from "../registry.js";
import { standingDialogs } from "./standingDialogs.js";

export const waitsOnDialog = async (session: string, screenOf: (session: string) => Promise<string | null>): Promise<boolean> =>
  mayHoldDialog(lastHookEvent.get(session)) || (await standingDialogs(session, screenOf)).length > 0;

/** What keeps a line of the host's own from a session: one that waits for the user, what changes when that may be over, and
 *  text left in its input box. */
export const holdOnHost = (screenOf: (session: string) => Promise<string | null>) => ({
  permissionPending: (session: string) => waitsOnDialog(session, screenOf),
  holdMark: dialogMark,
  textLeft: textLeftInBox,
});
