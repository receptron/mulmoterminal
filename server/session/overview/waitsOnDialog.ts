// Whether a session is stopped on a dialog its agent reported, as everything that types a line of the host's own asks it.
// The newest hook alone does not say: a background agent's moves it on while the dialog stays open, and one of two forms that
// is answered leaves the other.
import { mayHoldDialog } from "../activity/activity-hook.js";
import { lastHookEvent } from "../registry.js";
import { standingDialogs } from "./standingDialogs.js";

export const waitsOnDialog = async (session: string, screenOf: (session: string) => Promise<string | null>): Promise<boolean> =>
  mayHoldDialog(lastHookEvent.get(session)) || (await standingDialogs(session, screenOf)).length > 0;
